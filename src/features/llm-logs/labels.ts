import type { LlmLogKind } from "@/db/schema";

export const LLM_LOG_KIND_LABELS: Record<LlmLogKind, string> = {
  expansion: "検索語展開",
  analysis: "特許解析",
};
