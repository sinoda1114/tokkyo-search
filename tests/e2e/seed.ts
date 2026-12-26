import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { nanoid } from "nanoid";
import { cases, patents } from "../../src/db/schema";
import { E2E_DB_FILE } from "./config";

/**
 * 案件と特許を1件ずつE2E用DBへ直接登録する。
 * 検索APIを経由すると、IP単位で共有される回数制限を他のテストと取り合うため。
 */
export async function seedCaseAndPatent(): Promise<{ caseId: string; patentId: string }> {
  const client = createClient({ url: `file:${E2E_DB_FILE}` });
  const caseId = nanoid();
  const patentId = nanoid();
  try {
    const db = drizzle(client);
    await db.insert(cases).values({ id: caseId, name: "E2Eテスト案件" });
    await db.insert(patents).values({
      id: patentId,
      publicationNumber: `JP-${patentId}-A`,
      title: "テスト特許",
    });
  } finally {
    client.close();
  }
  return { caseId, patentId };
}
