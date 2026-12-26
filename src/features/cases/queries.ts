import { desc, eq } from "drizzle-orm";
import { cases } from "@/db/schema";

export type CaseListItem = typeof cases.$inferSelect;

const MAX_CASES = 200;

export async function getCases(): Promise<CaseListItem[]> {
  const { db } = await import("@/db/client");
  return db.select().from(cases).orderBy(desc(cases.updatedAt)).limit(MAX_CASES);
}

export async function getCaseById(caseId: string): Promise<CaseListItem | undefined> {
  const { db } = await import("@/db/client");
  const rows = await db.select().from(cases).where(eq(cases.id, caseId)).limit(1);
  return rows[0];
}
