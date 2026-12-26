import { searchTermTypeValues, type SearchTermType } from "@/db/schema";

export const TERM_TYPE_LABELS: Record<SearchTermType, string> = {
  original: "入力語",
  synonym: "類義語",
  broader: "上位概念",
  narrower: "下位概念",
  material: "材質",
  function: "機能",
  effect: "効果",
  english: "英語表現",
};

export const TERM_TYPE_ORDER: readonly SearchTermType[] = searchTermTypeValues;
