import { and, asc, eq, isNull } from "drizzle-orm";
import { searchTerms, searchTermTypeValues, type SearchTermType } from "@/db/schema";

export type SearchTermRow = typeof searchTerms.$inferSelect;
export type SearchTermsByType = Record<SearchTermType, SearchTermRow[]>;

function emptyGroups(): SearchTermsByType {
  return Object.fromEntries(
    searchTermTypeValues.map((type) => [type, [] as SearchTermRow[]]),
  ) as SearchTermsByType;
}

export async function getSearchTermsByCase(caseId: string): Promise<SearchTermsByType> {
  const { db } = await import("@/db/client");
  const rows = await db
    .select()
    .from(searchTerms)
    .where(eq(searchTerms.caseId, caseId))
    .orderBy(asc(searchTerms.createdAt));

  const grouped = emptyGroups();
  for (const row of rows) {
    grouped[row.termType].push(row);
  }
  return grouped;
}

export interface TermGroupRoot {
  id: string;
  text: string;
}

/** 検索語グループの先頭の語（親を持たない語）を登録順に取得する。語の追加先の選択肢に使う。 */
export async function getTermGroupRoots(caseId: string): Promise<TermGroupRoot[]> {
  const { db } = await import("@/db/client");
  return db
    .select({ id: searchTerms.id, text: searchTerms.text })
    .from(searchTerms)
    .where(and(eq(searchTerms.caseId, caseId), isNull(searchTerms.parentTermId)))
    .orderBy(asc(searchTerms.createdAt));
}
