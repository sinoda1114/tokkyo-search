import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema";

export async function createTestDb() {
  const client = createClient({ url: ":memory:" });
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return db;
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;

/** 1つのDBを共有するテストが互いの行に影響されないよう、全テーブルを空にする。 */
export async function clearTestDb(db: TestDb): Promise<void> {
  await db.delete(schema.llmLogs);
  await db.delete(schema.cases);
  await db.delete(schema.patents);
}
