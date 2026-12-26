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
import { patents } from "@/db/schema";
import { eq } from "drizzle-orm";
import {
  buildPatentLookupQuery,
  lookupPatentByPublicationNumber,
} from "@/features/patents/patent-lookup-service";

function buildLookupRow(overrides: Record<string, unknown> = {}) {
  return {
    publication_number: "JP-2020000001-A",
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
    cited_publications: ["JP-1999000001-A"],
    ...overrides,
  };
}

beforeEach(async () => {
  await clearTestDb(db);
  runSearchQueryMock.mockReset();
});

describe("buildPatentLookupQuery", () => {
  it("publicationNumberの完全一致・LIMIT1のクエリを組み立てる（claims_jaは含めない）", () => {
    const query = buildPatentLookupQuery("test-project", "patents_jp", ["JP-2020000001-A"]);

    expect(query.sql).toContain("WHERE publication_number IN (@publicationNumber0)");
    expect(query.sql).toContain("LIMIT 1");
    expect(query.sql).not.toContain("claims_ja");
    expect(query.sql).toContain("`test-project.patents_jp.publications`");
    expect(query.params).toEqual({ publicationNumber0: "JP-2020000001-A" });
  });

  it("publicationNumberが空文字の場合はエラーを投げる", () => {
    expect(() => buildPatentLookupQuery("test-project", "patents_jp", ["  "])).toThrow();
  });

  it("projectId/datasetに不正な文字が含まれる場合はエラーを投げる", () => {
    expect(() => buildPatentLookupQuery("bad project", "patents_jp", ["JP-2020000001-A"])).toThrow();
    expect(() => buildPatentLookupQuery("test-project", "bad dataset", ["JP-2020000001-A"])).toThrow();
  });
});

describe("lookupPatentByPublicationNumber", () => {
  it("日本の公報の書き方でも、登録済みの特許をBigQueryを呼ばずに見つける", async () => {
    await db.insert(patents).values({ id: "p15", publicationNumber: "JP-2015000123-A" });

    expect(await lookupPatentByPublicationNumber("特開2015-000123号公報")).toEqual({
      patentId: "p15",
    });
    expect(runSearchQueryMock).not.toHaveBeenCalled();
  });

  it("種別が決まらない特許公報は、候補をまとめて1回で問い合わせる", async () => {
    runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 0 });

    await lookupPatentByPublicationNumber("特許第6123456号");

    expect(runSearchQueryMock).toHaveBeenCalledTimes(1);
    expect(runSearchQueryMock.mock.calls[0][0].params).toEqual({
      publicationNumber0: "JP-6123456-B2",
      publicationNumber1: "JP-6123456-B1",
    });
  });

  it("patentsに既に存在する場合、BigQueryを呼ばずそのpatentIdを返す", async () => {
    await db.insert(patents).values({
      id: "existing-id",
      publicationNumber: "JP-2020000001-A",
      title: "既存タイトル",
    });

    const result = await lookupPatentByPublicationNumber("JP-2020000001-A");

    expect(result).toEqual({ patentId: "existing-id" });
    expect(runSearchQueryMock).not.toHaveBeenCalled();
  });

  it("patentsに存在しない場合、BigQueryへ問い合わせてpatentsへ保存しpatentIdを返す", async () => {
    runSearchQueryMock.mockResolvedValue({
      rows: [buildLookupRow({ publication_number: "JP-2020000010-A" })],
      totalBytesProcessed: 10,
    });

    const result = await lookupPatentByPublicationNumber("JP-2020000010-A");

    expect(result).not.toBeNull();
    expect(runSearchQueryMock).toHaveBeenCalledTimes(1);

    const calledQuery = runSearchQueryMock.mock.calls[0][0];
    const expectedQuery = buildPatentLookupQuery("test-project", "patents_jp", ["JP-2020000010-A"]);
    expect(calledQuery.sql).toBe(expectedQuery.sql);
    expect(calledQuery.params).toEqual(expectedQuery.params);

    const rows = await db
      .select()
      .from(patents)
      .where(eq(patents.publicationNumber, "JP-2020000010-A"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      publicationNumber: "JP-2020000010-A",
      applicationNumber: "2020-000001",
      countryCode: "JP",
      kindCode: "A",
      title: "半導体パッケージ構造",
      abstract: "本発明は半導体パッケージに関する",
      assignees: ["テスト工業株式会社"],
      ipcCodes: ["H01L23/00"],
      cpcCodes: ["H01L23/00"],
      citedPublications: ["JP-1999000001-A"],
      publicationDate: "2020-05-01",
      filingDate: "2019-01-01",
    });
    expect(result?.patentId).toBe(rows[0].id);
  });

  it("BigQueryでも見つからない場合、nullを返しpatentsへ何も保存しない", async () => {
    runSearchQueryMock.mockResolvedValue({ rows: [], totalBytesProcessed: 0 });

    const result = await lookupPatentByPublicationNumber("JP-NOTFOUND-A");

    expect(result).toBeNull();
    const rows = await db
      .select()
      .from(patents)
      .where(eq(patents.publicationNumber, "JP-NOTFOUND-A"));
    expect(rows).toHaveLength(0);
  });

  it("問い合わせ中に同じ特許が登録された場合、重複挿入せず既存idを維持したまま更新する", async () => {
    runSearchQueryMock.mockImplementation(async () => {
      await db.insert(patents).values({
        id: "existing-id-2",
        publicationNumber: "JP-2020000002-A",
        title: "旧タイトル",
      });
      return {
        rows: [buildLookupRow({ publication_number: "JP-2020000002-A", title_ja: "新タイトル" })],
        totalBytesProcessed: 10,
      };
    });

    const result = await lookupPatentByPublicationNumber("JP-2020000002-A");

    expect(result).toEqual({ patentId: "existing-id-2" });
    const rows = await db
      .select()
      .from(patents)
      .where(eq(patents.publicationNumber, "JP-2020000002-A"));
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("新タイトル");
  });
});
