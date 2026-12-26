import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import { casePatents, patents, type CasePatentStatus } from "@/db/schema";
import type { Patent } from "./queries";

export type CasePatentRow = typeof casePatents.$inferSelect;

export async function getCasePatentStatus(
  caseId: string,
  patentId: string,
): Promise<CasePatentRow | undefined> {
  const { db } = await import("@/db/client");
  const rows = await db
    .select()
    .from(casePatents)
    .where(and(eq(casePatents.caseId, caseId), eq(casePatents.patentId, patentId)))
    .limit(1);
  return rows[0];
}

/** 案件の評価をまとめて取得する。一覧で行ごとに `getCasePatentStatus` を呼ぶと N+1 になるため。 */
export async function getCasePatentStatusesByCase(caseId: string): Promise<CasePatentRow[]> {
  const { db } = await import("@/db/client");
  return db.select().from(casePatents).where(eq(casePatents.caseId, caseId));
}

export interface EvaluatedPatentItem {
  patent: Pick<Patent, "id" | "publicationNumber" | "title">;
  evaluation: CasePatentRow;
}

/**
 * 評価済み（status !== "unrated"）の特許を、重要→参考→対象外、同じ評価の中では新しく評価した順に取得する。
 * 上限で切れるときに重要なものから残るよう、並べ替えはDB側で行う。`limit` を省くと全件を返す。
 */
export async function getEvaluatedPatentsByCase(
  caseId: string,
  limit?: number,
): Promise<EvaluatedPatentItem[]> {
  const { db } = await import("@/db/client");
  const query = db
    .select({
      patent: {
        id: patents.id,
        publicationNumber: patents.publicationNumber,
        title: patents.title,
      },
      evaluation: casePatents,
    })
    .from(casePatents)
    .innerJoin(patents, eq(casePatents.patentId, patents.id))
    .where(and(eq(casePatents.caseId, caseId), ne(casePatents.status, "unrated")))
    .orderBy(
      sql`case ${casePatents.status} when 'important' then 0 when 'reference' then 1 else 2 end`,
      desc(casePatents.updatedAt),
      asc(patents.publicationNumber),
    );
  return limit === undefined ? query : query.limit(limit);
}

/** 評価ごとの件数を取得する。一覧が上限で切れていても、正しい件数を見せるために使う。 */
export async function countEvaluationsByStatus(
  caseId: string,
): Promise<Record<CasePatentStatus, number>> {
  const { db } = await import("@/db/client");
  const rows = await db
    .select({ status: casePatents.status, count: count() })
    .from(casePatents)
    .where(eq(casePatents.caseId, caseId))
    .groupBy(casePatents.status);
  const counts = { unrated: 0, important: 0, reference: 0, excluded: 0 };
  for (const row of rows) {
    counts[row.status] = row.count;
  }
  return counts;
}
