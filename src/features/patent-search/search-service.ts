import { eq, inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { env } from "@/lib/env";
import { cases, patents, searchResults, searchRunTerms, searchRuns, searchTerms } from "@/db/schema";
import { runSearchQuery } from "@/lib/bigquery/client";
import { normalizeBigQueryDate, type BigQueryDateLike } from "@/lib/bigquery/date";
import { BigQueryCostLimitError } from "@/lib/bigquery/cost-guard";
import { resolveRootId } from "@/features/search-terms/term-root";
import { buildSearchQuery, type SearchConditions } from "./query-builder";
import { BigQueryTimeoutError } from "@/lib/bigquery/errors";
import { SearchValidationError } from "./errors";
import { normalizeForMatch } from "./normalize-text";

const UNEXPECTED_ERROR_MESSAGE = "検索の実行に失敗しました";

type SearchTermRow = typeof searchTerms.$inferSelect;

export interface RunSearchInput {
  caseId: string;
  termIds: string[];
  dateFrom: string;
  dateTo: string;
  searchClaims?: boolean;
  assignee?: string;
  ipcPrefix?: string;
}

export interface RunSearchResult {
  searchRunId: string;
  resultCount: number;
  bytesBilled: number;
}

interface PublicationRow {
  publication_number: string;
  application_number: string | null;
  country_code: string | null;
  kind_code: string | null;
  publication_date: BigQueryDateLike;
  filing_date: BigQueryDateLike;
  title_ja: string | null;
  abstract_ja: string | null;
  assignees: string[] | null;
  ipc_codes: string[] | null;
  cpc_codes: string[] | null;
  cited_publications: string[] | null;
  total_match_count: number;
}

function findMatchedTerms(row: PublicationRow, termTexts: string[]): string[] {
  const haystack = normalizeForMatch(`${row.title_ja ?? ""} ${row.abstract_ja ?? ""}`);
  return termTexts.filter((term) => haystack.includes(normalizeForMatch(term)));
}

function groupTermsByRoot(
  orderedTerms: SearchTermRow[],
  allTermsById: Map<string, SearchTermRow>,
): string[][] {
  const groupOrder: string[] = [];
  const textsByRootId = new Map<string, string[]>();

  for (const term of orderedTerms) {
    const rootId = resolveRootId(term, allTermsById);
    if (!textsByRootId.has(rootId)) {
      textsByRootId.set(rootId, []);
      groupOrder.push(rootId);
    }
    textsByRootId.get(rootId)!.push(term.text);
  }

  return groupOrder.map((rootId) => textsByRootId.get(rootId)!);
}

export async function runSearch(input: RunSearchInput): Promise<RunSearchResult> {
  const { db } = await import("@/db/client");

  const termRows = await db
    .select()
    .from(searchTerms)
    .where(inArray(searchTerms.id, input.termIds));
  const termsByCase = termRows.filter((term) => term.caseId === input.caseId);
  const termById = new Map(termsByCase.map((term) => [term.id, term]));

  const orderedTerms = Array.from(new Set(input.termIds))
    .map((id) => termById.get(id))
    .filter((term): term is (typeof termsByCase)[number] => term !== undefined);

  if (orderedTerms.length === 0) {
    throw new SearchValidationError(
      "検索語が選択されていません。案件に紐づく検索語を1件以上選択してください。",
    );
  }

  // 選択されていない親もたどれるように、案件の全検索語を読む。
  const allCaseTerms = await db
    .select()
    .from(searchTerms)
    .where(eq(searchTerms.caseId, input.caseId));
  const allTermsById = new Map(allCaseTerms.map((term) => [term.id, term]));

  const termTexts = orderedTerms.map((term) => term.text);
  const termGroups = groupTermsByRoot(orderedTerms, allTermsById);
  const conditions: SearchConditions = {
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    termGroups,
    searchClaims: input.searchClaims,
    assignee: input.assignee,
    ipcPrefix: input.ipcPrefix,
  };

  const query = buildSearchQuery(env.GCP_PROJECT_ID, env.BQ_DATASET, conditions);
  const searchRunId = nanoid();

  try {
    const executionResult = await runSearchQuery<PublicationRow>(query);
    const rows = executionResult.rows;

    const patentValues = rows.map((row) => ({
      id: nanoid(),
      publicationNumber: row.publication_number,
      applicationNumber: row.application_number ?? null,
      countryCode: row.country_code ?? null,
      kindCode: row.kind_code ?? null,
      title: row.title_ja ?? null,
      abstract: row.abstract_ja ?? null,
      assignees: row.assignees ?? null,
      ipcCodes: row.ipc_codes ?? null,
      cpcCodes: row.cpc_codes ?? null,
      citedPublications: row.cited_publications ?? null,
      publicationDate: normalizeBigQueryDate(row.publication_date),
      filingDate: normalizeBigQueryDate(row.filing_date),
    }));

    const patentIdByPublicationNumber = new Map<string, string>();
    if (patentValues.length > 0) {
      const upserted = await db
        .insert(patents)
        .values(patentValues)
        .onConflictDoUpdate({
          target: patents.publicationNumber,
          set: {
            applicationNumber: sql`excluded.application_number`,
            countryCode: sql`excluded.country_code`,
            kindCode: sql`excluded.kind_code`,
            title: sql`excluded.title`,
            abstract: sql`excluded.abstract`,
            assignees: sql`excluded.assignees`,
            ipcCodes: sql`excluded.ipc_codes`,
            cpcCodes: sql`excluded.cpc_codes`,
            citedPublications: sql`excluded.cited_publications`,
            publicationDate: sql`excluded.publication_date`,
            filingDate: sql`excluded.filing_date`,
            fetchedAt: sql`(unixepoch())`,
          },
        })
        .returning({ id: patents.id, publicationNumber: patents.publicationNumber });

      for (const row of upserted) {
        patentIdByPublicationNumber.set(row.publicationNumber, row.id);
      }
    }

    const totalMatchCount = rows[0]?.total_match_count ?? 0;
    const conditionsWithTotal: SearchConditions = { ...conditions, totalMatchCount };

    const resultValues = rows.map((row, index) => {
      const patentId = patentIdByPublicationNumber.get(row.publication_number);
      if (!patentId) {
        throw new Error(
          `patents のupsert結果に publicationNumber=${row.publication_number} が見つかりません`,
        );
      }
      return {
        searchRunId,
        patentId,
        rank: index + 1,
        matchedTerms: findMatchedTerms(row, termTexts),
      };
    });

    // 途中で失敗したときに「成功」だけが履歴に残らないよう、まとめて保存する。
    await db.batch([
      db.insert(searchRuns).values({
        id: searchRunId,
        caseId: input.caseId,
        conditions: conditionsWithTotal,
        status: "success",
        resultCount: rows.length,
        bytesBilled: executionResult.totalBytesProcessed,
      }),
      // 検索中に削除された語があっても、課金済みの結果を保存できるよう、今ある語だけを記録する。
      db.insert(searchRunTerms).select(
        db
          .select({ searchRunId: sql<string>`${searchRunId}`.as("search_run_id"), searchTermId: searchTerms.id })
          .from(searchTerms)
          .where(inArray(searchTerms.id, orderedTerms.map((term) => term.id))),
      ),
      ...(resultValues.length > 0 ? [db.insert(searchResults).values(resultValues)] : []),
      db.update(cases).set({ updatedAt: new Date() }).where(eq(cases.id, input.caseId)),
    ]);

    return {
      searchRunId,
      resultCount: rows.length,
      bytesBilled: executionResult.totalBytesProcessed,
    };
  } catch (error: unknown) {
    const isExpected = error instanceof BigQueryCostLimitError || error instanceof BigQueryTimeoutError;
    if (!isExpected) {
      console.error("検索の実行に失敗しました", error);
    }
    await recordFailedRun({
      id: searchRunId,
      caseId: input.caseId,
      conditions,
      status: "error",
      errorMessage: isExpected ? error.message : UNEXPECTED_ERROR_MESSAGE,
    });
    throw error;
  }
}

/** 失敗した検索を履歴に残す。履歴を残せなくても、呼び出し元には元の検索エラーを伝える。 */
async function recordFailedRun(run: typeof searchRuns.$inferInsert): Promise<void> {
  try {
    const { db } = await import("@/db/client");
    await db.insert(searchRuns).values(run);
  } catch (error: unknown) {
    console.error("失敗した検索の履歴を保存できませんでした", error);
  }
}
