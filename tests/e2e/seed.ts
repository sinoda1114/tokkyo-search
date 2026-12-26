import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { nanoid } from "nanoid";
import { cases, patents, searchResults, searchRuns, searchTerms } from "../../src/db/schema";
import { E2E_DB_FILE } from "./config";

/**
 * 案件と、特許1件を含む検索結果をE2E用DBへ直接登録する。
 * 検索APIを経由すると、IP単位で共有される回数制限を他のテストと取り合うため。
 */
export async function seedCaseAndPatent(): Promise<{
  caseId: string;
  patentId: string;
  runId: string;
}> {
  const client = createClient({ url: `file:${E2E_DB_FILE}` });
  const caseId = nanoid();
  const patentId = nanoid();
  const runId = nanoid();
  try {
    const db = drizzle(client);
    await db.insert(cases).values({ id: caseId, name: "E2Eテスト案件" });
    await db.insert(patents).values({
      id: patentId,
      publicationNumber: `JP-${patentId}-A`,
      title: "テスト特許",
    });
    await db.insert(searchRuns).values({
      id: runId,
      caseId,
      conditions: { dateFrom: "2020-01-01", dateTo: "2020-12-31", termGroups: [["テスト"]] },
      status: "success",
      resultCount: 1,
    });
    await db.insert(searchResults).values({ searchRunId: runId, patentId, rank: 1 });
  } finally {
    client.close();
  }
  return { caseId, patentId, runId };
}

export async function seedOriginalTerms(caseId: string, texts: string[]): Promise<void> {
  const client = createClient({ url: `file:${E2E_DB_FILE}` });
  try {
    await drizzle(client)
      .insert(searchTerms)
      .values(
        texts.map((text) => ({
          id: nanoid(),
          caseId,
          text,
          termType: "original" as const,
          source: "user" as const,
        })),
      );
  } finally {
    client.close();
  }
}
