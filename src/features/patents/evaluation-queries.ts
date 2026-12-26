import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import { casePatents, patents, type CasePatentStatus } from "@/db/schema";
import type { Patent } from "./queries";

export type CasePatentRow = typeof casePatents.$inferSelect;

/**
 * 案件・特許の組み合わせに対する評価を1件取得する。存在しない場合はundefinedを返す
 * （評価が未保存＝未評価とみなす。呼び出し側で"unrated"扱いにする）。
 * `@/db/client` は関数呼び出し時に遅延インポートする（他featureと同じパターン）。
 */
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

/**
 * 案件に紐づく評価を一括取得する（未評価＝行が存在しない特許は含まれない）。
 * 検索結果一覧のように多数の特許を1画面に表示する場合、行ごとに`getCasePatentStatus`を
 * 呼ぶとN+1になるため、呼び出し側でMap化して各行にpropsとして渡す想定。
 */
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
