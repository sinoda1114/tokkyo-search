import { casePatentStatusValues, type CasePatentStatus } from "@/db/schema";

export const CASE_PATENT_STATUS_LABELS: Record<CasePatentStatus, string> = {
  unrated: "未評価",
  important: "重要",
  reference: "参考",
  excluded: "対象外",
};

export const EVALUATED_STATUS_ORDER: readonly CasePatentStatus[] = casePatentStatusValues.filter(
  (status) => status !== "unrated",
);
