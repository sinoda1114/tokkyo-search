import { asc, desc, eq } from "drizzle-orm";
import { patents, searchResults, searchRuns } from "@/db/schema";

export type SearchRunRow = typeof searchRuns.$inferSelect;

export interface SearchResultItem {
  patentId: string;
  publicationNumber: string;
  title: string | null;
  abstract: string | null;
  assignees: string[] | null;
  publicationDate: string | null;
  rank: number;
  matchedTerms: string[] | null;
}

/**
 * 案件に紐づく検索実行履歴を実行日時の降順で取得する。`limit` を省くと全件を返す。
 * `@/db/client` は関数呼び出し時に遅延インポートする（他featureと同じパターン）。
 */
export async function getSearchRunsByCase(
  caseId: string,
  limit?: number,
): Promise<SearchRunRow[]> {
  const { db } = await import("@/db/client");
  const query = db
    .select()
    .from(searchRuns)
    .where(eq(searchRuns.caseId, caseId))
    .orderBy(desc(searchRuns.executedAt));
  return limit === undefined ? query : query.limit(limit);
}

/** IDで検索実行を1件取得する。存在しない場合はundefinedを返す。 */
export async function getSearchRunById(searchRunId: string): Promise<SearchRunRow | undefined> {
  const { db } = await import("@/db/client");
  const rows = await db.select().from(searchRuns).where(eq(searchRuns.id, searchRunId)).limit(1);
  return rows[0];
}

/** 検索実行に紐づく検索結果を、patentsとJOINしてrank順に取得する。 */
export async function getSearchResultsByRun(searchRunId: string): Promise<SearchResultItem[]> {
  const { db } = await import("@/db/client");
  return db
    .select({
      patentId: patents.id,
      publicationNumber: patents.publicationNumber,
      title: patents.title,
      abstract: patents.abstract,
      assignees: patents.assignees,
      publicationDate: patents.publicationDate,
      rank: searchResults.rank,
      matchedTerms: searchResults.matchedTerms,
    })
    .from(searchResults)
    .innerJoin(patents, eq(searchResults.patentId, patents.id))
    .where(eq(searchResults.searchRunId, searchRunId))
    .orderBy(asc(searchResults.rank));
}
