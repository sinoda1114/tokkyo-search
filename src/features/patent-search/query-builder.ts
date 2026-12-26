/**
 * BigQuery JP派生テーブル（`patents_jp.publications`）向けの検索クエリを組み立てる。
 * 
 * - 検索は日付範囲を必須にし、パーティションで読む量を抑える。
 * - ユーザー入力はすべて名前付きパラメータで渡し、SQL へ直接埋め込まない。
 */

import { normalizeForMatch } from "./normalize-text";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const IDENTIFIER_PATTERN = /^[A-Za-z0-9_-]+$/;

const SEARCH_COLUMNS = [
  "publication_number",
  "application_number",
  "country_code",
  "kind_code",
  "publication_date",
  "filing_date",
  "title_ja",
  "abstract_ja",
  "assignees",
  "ARRAY(SELECT DISTINCT c FROM UNNEST(ipc_codes) AS c) AS ipc_codes",
  "ARRAY(SELECT DISTINCT c FROM UNNEST(cpc_codes) AS c) AS cpc_codes",
  "cited_publications",
  // 件数だけを別のクエリで数えると、スキャンの費用が二重にかかる。
  "COUNT(*) OVER() AS total_match_count",
] as const;

export const RESULT_LIMIT = 200;

export interface SearchConditions {
  /** 検索対象の下限日（'YYYY-MM-DD'、必須）。パーティションプルーニングのガードとして必須。 */
  dateFrom: string;
  /** 検索対象の上限日（'YYYY-MM-DD'、必須）。 */
  dateTo: string;
  /** 外側の配列がAND、内側の配列がOR。例: [["放熱","冷却"], ["半導体","電子部品"]] */
  termGroups: string[][];
  searchClaims?: boolean;
  assignee?: string;
  ipcPrefix?: string;
  /** 総ヒット件数（LIMIT適用前）。クエリの組み立てには使わず、`search_runs.conditions` への保存用。 */
  totalMatchCount?: number;
}

export interface BuiltQuery {
  sql: string;
  params: Record<string, unknown>;
}

function validateIdentifier(value: string, label: string): void {
  if (!IDENTIFIER_PATTERN.test(value)) {
    throw new Error(
      `${label} に使用できない文字が含まれています（英数字・アンダースコア・ハイフンのみ許可）: ${value}`,
    );
  }
}

function validateDate(value: string, label: string): void {
  if (!value || value.trim() === "") {
    throw new Error(`${label} は必須です（パーティションプルーニングのため日付範囲指定が必要）`);
  }
  if (!DATE_PATTERN.test(value)) {
    throw new Error(`${label} の形式が不正です（'YYYY-MM-DD'で指定してください）: ${value}`);
  }
}

function escapeRegexLiteral(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** グループ内の語を、表記をそろえて重複を除いたうえで正規表現のORパターンへ変換する。 */
function buildGroupPattern(group: string[]): string {
  const escaped = Array.from(new Set(group.map(normalizeForMatch)), escapeRegexLiteral);
  return escaped.length === 1 ? escaped[0] : `(${escaped.join("|")})`;
}

function normalizeTermGroups(termGroups: string[][]): string[][] {
  return termGroups
    .map((group) => group.map((term) => term.trim()).filter((term) => term.length > 0))
    .filter((group) => group.length > 0);
}

function buildTableRef(projectId: string, dataset: string): string {
  validateIdentifier(projectId, "projectId");
  validateIdentifier(dataset, "dataset");
  return `\`${projectId}.${dataset}.publications\``;
}

export function buildSearchQuery(
  projectId: string,
  dataset: string,
  conditions: SearchConditions,
): BuiltQuery {
  const tableRef = buildTableRef(projectId, dataset);
  validateDate(conditions.dateFrom, "dateFrom");
  validateDate(conditions.dateTo, "dateTo");
  if (conditions.dateFrom > conditions.dateTo) {
    throw new Error("dateFrom は dateTo 以前の日付を指定してください");
  }
  const normalizedGroups = normalizeTermGroups(conditions.termGroups);
  if (normalizedGroups.length === 0) {
    throw new Error("termGroups は1件以上、各グループに1件以上の検索語を指定してください");
  }
  const groupPatterns = normalizedGroups.map(buildGroupPattern);
  const searchColumns = ["title_ja", "abstract_ja"];
  if (conditions.searchClaims) {
    searchColumns.push("claims_ja");
  }

  const params: Record<string, unknown> = {
    dateFrom: conditions.dateFrom,
    dateTo: conditions.dateTo,
  };
  groupPatterns.forEach((pattern, index) => {
    params[`pattern${index}`] = pattern;
  });

  const groupClauses = groupPatterns.map((_, index) => {
    const matches = searchColumns.map(
      (column) => `REGEXP_CONTAINS(NORMALIZE_AND_CASEFOLD(${column}, NFKC), @pattern${index})`,
    );
    return `(${matches.join(" OR ")})`;
  });

  const whereClauses = [
    "publication_date >= DATE(@dateFrom)",
    "publication_date <= DATE(@dateTo)",
    ...groupClauses,
  ];

  if (conditions.assignee && conditions.assignee.trim() !== "") {
    params.assignee = normalizeForMatch(conditions.assignee.trim());
    whereClauses.push("EXISTS (SELECT 1 FROM UNNEST(assignees) AS a WHERE STRPOS(NORMALIZE_AND_CASEFOLD(a, NFKC), @assignee) > 0)");
  }

  if (conditions.ipcPrefix && conditions.ipcPrefix.trim() !== "") {
    params.ipcPrefix = conditions.ipcPrefix.trim().normalize("NFKC").toUpperCase();
    whereClauses.push("EXISTS (SELECT 1 FROM UNNEST(ipc_codes) AS c WHERE STARTS_WITH(c, @ipcPrefix))");
  }

  const sql = [
    `SELECT ${SEARCH_COLUMNS.join(", ")}`,
    `FROM ${tableRef}`,
    `WHERE ${whereClauses.join("\n  AND ")}`,
    "ORDER BY publication_date DESC",
    `LIMIT ${RESULT_LIMIT}`,
  ].join("\n");

  return { sql, params };
}

export function buildClaimsLookupQuery(
  projectId: string,
  dataset: string,
  publicationNumber: string,
): BuiltQuery {
  const tableRef = buildTableRef(projectId, dataset);
  if (!publicationNumber || publicationNumber.trim() === "") {
    throw new Error("publicationNumber は必須です");
  }

  const sql = [
    "SELECT claims_ja",
    `FROM ${tableRef}`,
    "WHERE publication_number = @publicationNumber",
    "LIMIT 1",
  ].join("\n");

  return { sql, params: { publicationNumber } };
}
