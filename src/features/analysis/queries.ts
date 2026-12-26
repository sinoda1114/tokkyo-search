import { eq } from "drizzle-orm";
import { patentAnalyses } from "@/db/schema";

export type PatentAnalysis = typeof patentAnalyses.$inferSelect;

export async function getAnalysisByPatentId(
  patentId: string,
): Promise<PatentAnalysis | undefined> {
  const { db } = await import("@/db/client");
  const rows = await db
    .select()
    .from(patentAnalyses)
    .where(eq(patentAnalyses.patentId, patentId))
    .limit(1);
  return rows[0];
}
