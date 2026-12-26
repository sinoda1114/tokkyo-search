import { type SearchTermType } from "@/db/schema";

const FALLBACK_TERM_TYPE: SearchTermType = "synonym";

/** 古い解析結果には日本語や自由記述の種類が残っているため、既知の表記に読み替える。 */
const CANDIDATE_TYPE_ALIASES: Record<string, SearchTermType> = {
  synonym: "synonym",
  類義語: "synonym",
  broader: "broader",
  上位概念: "broader",
  上位: "broader",
  narrower: "narrower",
  下位概念: "narrower",
  下位: "narrower",
  material: "material",
  材質: "material",
  function: "function",
  機能: "function",
  effect: "effect",
  効果: "effect",
  english: "english",
  英語: "english",
  英語表現: "english",
};

export function mapAnalysisCandidateType(type: string): SearchTermType {
  const normalized = type.trim().toLowerCase();
  return CANDIDATE_TYPE_ALIASES[normalized] ?? FALLBACK_TERM_TYPE;
}
