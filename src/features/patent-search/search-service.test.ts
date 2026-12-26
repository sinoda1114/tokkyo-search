import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db/client", async () => {
  const { createTestDb } = await import("@/db/test-utils");
  const testDb = await createTestDb();
  return { db: testDb };
});

vi.mock("@/lib/env", () => ({
  env: { GCP_PROJECT_ID: "test-project", BQ_DATASET: "patents_jp" },
}));

const { runSearchQueryMock } = vi.hoisted(() => ({
  runSearchQueryMock: vi.fn(),
}));

vi.mock("@/lib/bigquery/client", () => ({
  runSearchQuery: runSearchQueryMock,
}));

import { db } from "@/db/client";
import { clearTestDb } from "@/db/test-utils";
import { cases, patents, searchResults, searchRuns, searchRunTerms, searchTerms } from "@/db/schema";
import { eq } from "drizzle-orm";
import { BigQueryCostLimitError } from "@/lib/bigquery/cost-guard";
import { buildSearchQuery } from "@/features/patent-search/query-builder";
import { SearchValidationError } from "@/features/patent-search/errors";
import { runSearch, type RunSearchInput } from "@/features/patent-search/search-service";

async function seedCase(caseId: string): Promise<void> {
  await db.insert(cases).values({ id: caseId, name: "テスト案件" });
}

async function seedTerm(
  id: string,
  caseId: string,
  text: string,
  options?: { parentTermId?: string; termType?: (typeof searchTerms.$inferInsert)["termType"] },
): Promise<void> {
  await db.insert(searchTerms).values({
    id,
    caseId,
    termType: options?.termType ?? "original",
    text,
    source: options?.parentTermId ? "llm" : "user",
    parentTermId: options?.parentTermId,
  });
}

function buildPublicationRow(overrides: Record<string, unknown> = {}) {
  return {
    publication_number: "JP2020-000001A",
    application_number: "2020-000001",
    country_code: "JP",
    kind_code: "A",
    publication_date: "2020-05-01",
    filing_date: "2019-01-01",
    title_ja: "半導体パッケージ構造",
    abstract_ja: "本発明は半導体パッケージに関する",
    assignees: ["テスト工業株式会社"],
    ipc_codes: ["H01L23/00"],
    cpc_codes: ["H01L23/00"],
    cited_publications: ["JP1999-000001A"],
    total_match_count: 1,
    ...overrides,
  };
}

beforeEach(async () => {
  await clearTestDb(db);
  runSearchQueryMock.mockReset();
});

describe("runSearch の保存", () => {
  const input = { caseId: "case-s", dateFrom: "2020-01-01", dateTo: "2020-12-31" };

  it("同じ検索語IDが重複していても、結果まで保存する", async () => {
    await seedCase("case-s");
    await seedTerm("term-s", "case-s", "半導体");
    runSearchQueryMock.mockResolvedValue({ rows: [buildPublicationRow()], totalBytesProcessed: 1 });

    await runSearch({ ...input, termIds: ["term-s", "term-s"] });

    expect(await db.select().from(searchResults)).toHaveLength(1);
    expect(await db.select().from(searchRunTerms)).toHaveLength(1);
  });

  it("検索中に検索語が削除されても、結果を保存する", async () => {
    await seedCase("case-s");
    await seedTerm("term-s", "case-s", "半導体");
    runSearchQueryMock.mockImplementation(async () => {
      await db.delete(searchTerms);
      return { rows: [buildPublicationRow()], totalBytesProcessed: 1 };
    });

    const result = await runSearch({ ...input, termIds: ["term-s"] });

    expect(result.resultCount).toBe(1);
    expect(await db.select().from(searchResults)).toHaveLength(1);
    expect(await db.select().from(searchRunTerms)).toEqual([]);
  });

  it("結果の保存に失敗したとき、成功の履歴を残さない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seedCase("case-s");
    await seedTerm("term-s", "case-s", "半導体");
    // 同じ公開番号が2行返ると、検索結果の主キーが重複して保存に失敗する。
    runSearchQueryMock.mockResolvedValue({
      rows: [buildPublicationRow(), buildPublicationRow()],
      totalBytesProcessed: 1,
    });

    await expect(runSearch({ ...input, termIds: ["term-s"] })).rejects.toThrow();

    const runs = await db.select().from(searchRuns);
    expect(runs.map((run) => [run.status, run.errorMessage])).toEqual([
      ["error", "検索の実行に失敗しました"],
    ]);
    expect(await db.select().from(searchResults)).toEqual([]);
  });

  it("予期しない失敗も履歴に残し、内部の詳細は履歴に書かない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seedCase("case-s");
    await seedTerm("term-s", "case-s", "半導体");
    runSearchQueryMock.mockRejectedValue(new Error("内部の詳細"));

    await expect(runSearch({ ...input, termIds: ["term-s"] })).rejects.toThrow("内部の詳細");

    const [run] = await db.select().from(searchRuns);
    expect(run).toMatchObject({ status: "error", errorMessage: "検索の実行に失敗しました" });
  });

  it("検索すると案件の更新日時が進む", async () => {
    await db
      .insert(cases)
      .values({ id: "case-s", name: "古い案件", updatedAt: new Date("2020-01-01T00:00:00Z") });
    await seedTerm("term-s", "case-s", "半導体");
    runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 1 });

    await runSearch({ ...input, termIds: ["term-s"] });

    const [caseItem] = await db.select().from(cases);
    expect(caseItem.updatedAt.getFullYear()).toBeGreaterThan(2020);
  });
});

describe("runSearch", () => {
  it("正常系: patents/searchRuns/searchResults/searchRunTermsを保存し、結果を返す", async () => {
    await seedCase("case-1");
    await seedTerm("term-1", "case-1", "半導体");
    runSearchQueryMock.mockResolvedValue({
      rows: [buildPublicationRow()],
      totalBytesProcessed: 12345,
    });

    const input: RunSearchInput = {
      caseId: "case-1",
      termIds: ["term-1"],
      dateFrom: "2000-01-01",
      dateTo: "2024-12-31",
    };

    const result = await runSearch(input);

    expect(result.resultCount).toBe(1);
    expect(result.bytesBilled).toBe(12345);
    expect(result.searchRunId).toBeTruthy();

    const runRows = await db.select().from(searchRuns).where(eq(searchRuns.id, result.searchRunId));
    expect(runRows).toHaveLength(1);
    expect(runRows[0]).toMatchObject({
      caseId: "case-1",
      status: "success",
      resultCount: 1,
      bytesBilled: 12345,
    });

    const patentRows = await db.select().from(patents);
    expect(patentRows).toHaveLength(1);
    expect(patentRows[0]).toMatchObject({
      publicationNumber: "JP2020-000001A",
      applicationNumber: "2020-000001",
      countryCode: "JP",
      kindCode: "A",
      title: "半導体パッケージ構造",
      abstract: "本発明は半導体パッケージに関する",
      assignees: ["テスト工業株式会社"],
      ipcCodes: ["H01L23/00"],
      cpcCodes: ["H01L23/00"],
      citedPublications: ["JP1999-000001A"],
      publicationDate: "2020-05-01",
      filingDate: "2019-01-01",
    });

    const resultRows = await db
      .select()
      .from(searchResults)
      .where(eq(searchResults.searchRunId, result.searchRunId));
    expect(resultRows).toHaveLength(1);
    expect(resultRows[0].rank).toBe(1);
    expect(resultRows[0].matchedTerms).toEqual(["半導体"]);
    expect(resultRows[0].patentId).toBe(patentRows[0].id);

    const runTermRows = await db
      .select()
      .from(searchRunTerms)
      .where(eq(searchRunTerms.searchRunId, result.searchRunId));
    expect(runTermRows).toHaveLength(1);
    expect(runTermRows[0].searchTermId).toBe("term-1");
  });

  it("query-builderに渡す条件が正しく組み立てられる（termIdsから実テキストを解決し、独立したルート語は別グループになる）", async () => {
    await seedCase("case-2");
    // parentTermIdを持たない語は互いに独立したルート＝別グループとして扱われる。
    await seedTerm("term-a", "case-2", "半導体");
    await seedTerm("term-b", "case-2", "放熱構造");
    runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 0 });

    await runSearch({
      caseId: "case-2",
      termIds: ["term-a", "term-b"],
      dateFrom: "2010-01-01",
      dateTo: "2020-01-01",
      searchClaims: true,
      assignee: "テスト工業",
      ipcPrefix: "H01L",
    });

    expect(runSearchQueryMock).toHaveBeenCalledTimes(1);
    const calledQuery = runSearchQueryMock.mock.calls[0][0];

    const expectedQuery = buildSearchQuery("test-project", "patents_jp", {
      dateFrom: "2010-01-01",
      dateTo: "2020-01-01",
      termGroups: [["半導体"], ["放熱構造"]],
      searchClaims: true,
      assignee: "テスト工業",
      ipcPrefix: "H01L",
    });

    expect(calledQuery.sql).toBe(expectedQuery.sql);
    expect(calledQuery.params.dateFrom).toBe("2010-01-01");
    expect(calledQuery.params.dateTo).toBe("2020-01-01");
    expect(calledQuery.params.assignee).toBe("テスト工業");
    expect(calledQuery.params.ipcPrefix).toBe("H01L");
  });

  it("既存特許（publicationNumberが一致）はpatentsを更新し、重複挿入しない", async () => {
    await seedCase("case-3");
    await seedTerm("term-3", "case-3", "半導体");
    await db.insert(patents).values({
      id: "existing-patent-id",
      publicationNumber: "JP2020-000003A",
      title: "旧タイトル",
    });
    runSearchQueryMock.mockResolvedValue({
      rows: [buildPublicationRow({ publication_number: "JP2020-000003A", title_ja: "新タイトル" })],
      totalBytesProcessed: 100,
    });

    const result = await runSearch({
      caseId: "case-3",
      termIds: ["term-3"],
      dateFrom: "2000-01-01",
      dateTo: "2024-12-31",
    });

    const patentRows = await db
      .select()
      .from(patents)
      .where(eq(patents.publicationNumber, "JP2020-000003A"));
    expect(patentRows).toHaveLength(1);
    expect(patentRows[0].id).toBe("existing-patent-id");
    expect(patentRows[0].title).toBe("新タイトル");

    const resultRows = await db
      .select()
      .from(searchResults)
      .where(eq(searchResults.searchRunId, result.searchRunId));
    expect(resultRows[0].patentId).toBe("existing-patent-id");
  });

  it("BigQueryCostLimitError発生時、status:errorでsearchRunsに保存し、re-throwする", async () => {
    await seedCase("case-4");
    await seedTerm("term-4", "case-4", "半導体");
    const patentCountBefore = (await db.select().from(patents)).length;
    const costError = new BigQueryCostLimitError("見積もりスキャン量が上限を超えています");
    runSearchQueryMock.mockRejectedValue(costError);

    await expect(
      runSearch({
        caseId: "case-4",
        termIds: ["term-4"],
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
      }),
    ).rejects.toThrow(BigQueryCostLimitError);

    const runRows = await db.select().from(searchRuns).where(eq(searchRuns.caseId, "case-4"));
    expect(runRows).toHaveLength(1);
    expect(runRows[0].status).toBe("error");
    expect(runRows[0].errorMessage).toContain("見積もりスキャン量が上限を超えています");
    expect(runRows[0].resultCount).toBeNull();

    const patentRows = await db.select().from(patents);
    expect(patentRows).toHaveLength(patentCountBefore);
  });

  it("termIdsが解決できない（存在しない/他案件のもの）場合、SearchValidationErrorを投げてBigQueryを呼ばない", async () => {
    await seedCase("case-5");
    await seedCase("case-other");
    await seedTerm("term-other", "case-other", "他案件の語");

    await expect(
      runSearch({
        caseId: "case-5",
        termIds: ["term-other", "not-exist"],
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
      }),
    ).rejects.toThrow(SearchValidationError);

    expect(runSearchQueryMock).not.toHaveBeenCalled();
  });

  it("複数結果のrankは検索結果の順序どおりに1から採番される", async () => {
    await seedCase("case-6");
    await seedTerm("term-6", "case-6", "半導体");
    runSearchQueryMock.mockResolvedValue({
      rows: [
        buildPublicationRow({ publication_number: "JP-A" }),
        buildPublicationRow({ publication_number: "JP-B" }),
        buildPublicationRow({ publication_number: "JP-C" }),
      ],
      totalBytesProcessed: 999,
    });

    const result = await runSearch({
      caseId: "case-6",
      termIds: ["term-6"],
      dateFrom: "2000-01-01",
      dateTo: "2024-12-31",
    });

    const resultRows = await db
      .select()
      .from(searchResults)
      .where(eq(searchResults.searchRunId, result.searchRunId));
    const byPublication = new Map<string, number>();
    const patentRows = await db.select().from(patents);
    for (const row of resultRows) {
      const patent = patentRows.find((p) => p.id === row.patentId);
      if (patent) byPublication.set(patent.publicationNumber, row.rank);
    }
    expect(byPublication.get("JP-A")).toBe(1);
    expect(byPublication.get("JP-B")).toBe(2);
    expect(byPublication.get("JP-C")).toBe(3);
  });

  it("matchedTermsはtitle/abstractに実際に含まれる検索語のみを記録する", async () => {
    await seedCase("case-7");
    await seedTerm("term-7a", "case-7", "半導体");
    await seedTerm("term-7b", "case-7", "存在しない語句");
    runSearchQueryMock.mockResolvedValue({
      rows: [buildPublicationRow({ title_ja: "半導体パッケージ", abstract_ja: "説明文" })],
      totalBytesProcessed: 1,
    });

    const result = await runSearch({
      caseId: "case-7",
      termIds: ["term-7a", "term-7b"],
      dateFrom: "2000-01-01",
      dateTo: "2024-12-31",
    });

    const resultRows = await db
      .select()
      .from(searchResults)
      .where(eq(searchResults.searchRunId, result.searchRunId));
    expect(resultRows[0].matchedTerms).toEqual(["半導体"]);
  });

  describe("検索語のグループ化（parentTermIdによるAND検索）", () => {
    it("parentTermIdで同じルートを持つ選択語は1つのグループ（OR）にまとめられる", async () => {
      await seedCase("case-8");
      await seedTerm("root-8", "case-8", "半導体");
      await seedTerm("child-8", "case-8", "セミコンダクタ", {
        parentTermId: "root-8",
        termType: "synonym",
      });
      runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 0 });

      await runSearch({
        caseId: "case-8",
        termIds: ["root-8", "child-8"],
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
      });

      const calledQuery = runSearchQueryMock.mock.calls[0][0];
      const expectedQuery = buildSearchQuery("test-project", "patents_jp", {
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
        termGroups: [["半導体", "セミコンダクタ"]],
      });
      expect(calledQuery.sql).toBe(expectedQuery.sql);
      expect(calledQuery.params.pattern0).toBe("(半導体|セミコンダクタ)");
      expect(calledQuery.params.pattern1).toBeUndefined();
    });

    it("親子関係のない2つのルート語は別グループ（AND）になる", async () => {
      await seedCase("case-9");
      await seedTerm("root-9a", "case-9", "放熱構造");
      await seedTerm("root-9b", "case-9", "半導体パッケージ");
      runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 0 });

      await runSearch({
        caseId: "case-9",
        termIds: ["root-9a", "root-9b"],
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
      });

      const calledQuery = runSearchQueryMock.mock.calls[0][0];
      expect(calledQuery.params.pattern0).toBe("放熱構造");
      expect(calledQuery.params.pattern1).toBe("半導体パッケージ");
    });

    it("孫語（parentTermIdが2階層先）も最終的なルートのグループにまとめられる", async () => {
      await seedCase("case-10");
      await seedTerm("root-10", "case-10", "放熱構造");
      await seedTerm("child-10", "case-10", "放熱機構", {
        parentTermId: "root-10",
        termType: "synonym",
      });
      await seedTerm("grandchild-10", "case-10", "heat dissipation structure", {
        parentTermId: "child-10",
        termType: "english",
      });
      runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 0 });

      await runSearch({
        caseId: "case-10",
        termIds: ["root-10", "grandchild-10"],
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
      });

      const calledQuery = runSearchQueryMock.mock.calls[0][0];
      expect(calledQuery.params.pattern0).toBe("(放熱構造|heat dissipation structure)");
      expect(calledQuery.params.pattern1).toBeUndefined();
    });

    it("片方のグループの語だけを選択解除すると、残ったグループだけでAND検索する", async () => {
      await seedCase("case-11");
      await seedTerm("root-11a", "case-11", "放熱構造");
      await seedTerm("root-11b", "case-11", "半導体パッケージ");
      runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 0 });

      // root-11bだけを選択（root-11aのグループは対象から外れている想定）
      await runSearch({
        caseId: "case-11",
        termIds: ["root-11b"],
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
      });

      const calledQuery = runSearchQueryMock.mock.calls[0][0];
      expect(calledQuery.params.pattern0).toBe("半導体パッケージ");
      expect(calledQuery.params.pattern1).toBeUndefined();
    });
  });

  describe("総ヒット件数（total_match_count）の保存", () => {
    it("BigQueryが返したtotal_match_countをsearchRuns.conditions.totalMatchCountとして保存する", async () => {
      await seedCase("case-12");
      await seedTerm("term-12", "case-12", "半導体");
      runSearchQueryMock.mockResolvedValue({
        rows: [
          buildPublicationRow({ publication_number: "JP-X", total_match_count: 250 }),
          buildPublicationRow({ publication_number: "JP-Y", total_match_count: 250 }),
        ],
        totalBytesProcessed: 999,
      });

      const result = await runSearch({
        caseId: "case-12",
        termIds: ["term-12"],
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
      });

      const runRows = await db.select().from(searchRuns).where(eq(searchRuns.id, result.searchRunId));
      const conditions = runRows[0].conditions as { totalMatchCount?: number };
      expect(conditions.totalMatchCount).toBe(250);
    });

    it("検索結果が0件のとき、totalMatchCountは0として保存する", async () => {
      await seedCase("case-13");
      await seedTerm("term-13", "case-13", "半導体");
      runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 0 });

      const result = await runSearch({
        caseId: "case-13",
        termIds: ["term-13"],
        dateFrom: "2000-01-01",
        dateTo: "2024-12-31",
      });

      const runRows = await db.select().from(searchRuns).where(eq(searchRuns.id, result.searchRunId));
      const conditions = runRows[0].conditions as { totalMatchCount?: number };
      expect(conditions.totalMatchCount).toBe(0);
    });
  });
});
