/** `search_runs.conditions` から読み取る、保存済みの検索条件。 */
export interface SavedSearchConditions {
  dateFrom?: string;
  dateTo?: string;
  termGroups?: string[][];
  searchClaims?: boolean;
  assignee?: string;
  ipcPrefix?: string;
  totalMatchCount?: number;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function parseTermGroups(record: Record<string, unknown>): string[][] | undefined {
  if (Array.isArray(record.termGroups)) {
    return record.termGroups.filter(isStringArray);
  }
  // グループ化する前の検索は、すべての語をORでつないで `terms` に保存していた。
  return isStringArray(record.terms) ? [record.terms] : undefined;
}

export function parseSavedConditions(value: unknown): SavedSearchConditions {
  if (typeof value !== "object" || value === null) {
    return {};
  }
  const record = value as Record<string, unknown>;
  return {
    dateFrom: typeof record.dateFrom === "string" ? record.dateFrom : undefined,
    dateTo: typeof record.dateTo === "string" ? record.dateTo : undefined,
    termGroups: parseTermGroups(record),
    searchClaims: typeof record.searchClaims === "boolean" ? record.searchClaims : undefined,
    assignee: typeof record.assignee === "string" ? record.assignee : undefined,
    ipcPrefix: typeof record.ipcPrefix === "string" ? record.ipcPrefix : undefined,
    totalMatchCount: typeof record.totalMatchCount === "number" ? record.totalMatchCount : undefined,
  };
}
