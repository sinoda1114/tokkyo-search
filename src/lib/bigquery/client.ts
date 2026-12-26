import { BigQuery } from "@google-cloud/bigquery";
import { env } from "@/lib/env";
import type { BuiltQuery } from "@/features/patent-search/query-builder";
import { withTimeout } from "@/lib/with-timeout";
import { assertWithinBudget } from "./cost-guard";
import { BigQueryTimeoutError } from "./errors";

/** 見積もりから結果の取得まで、1回の検索全体の待ち時間の上限。 */
const QUERY_TIMEOUT_MS = 60_000;

export interface QueryExecutionResult<T> {
  rows: T[];
  totalBytesProcessed: number;
}

/** サービスアカウントキーJSONのうち、認証に必要な最小限の形。 */
interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  project_id?: string;
}

/** dryRun/実行ジョブのmetadataから読み取りたい統計情報の最小限の形。 */
interface QueryJobMetadata {
  statistics?: {
    query?: {
      totalBytesProcessed?: string;
      totalBytesBilled?: string;
    };
  };
}

function isServiceAccountKey(value: unknown): value is ServiceAccountKey {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.client_email === "string" && typeof record.private_key === "string";
}

function parseServiceAccountKey(base64Key: string): ServiceAccountKey {
  const json = Buffer.from(base64Key, "base64").toString("utf-8");
  const parsed: unknown = JSON.parse(json);
  if (!isServiceAccountKey(parsed)) {
    throw new Error(
      "GCP_SERVICE_ACCOUNT_KEY のデコード結果が不正です（client_email/private_keyを含むJSONが必要）",
    );
  }
  return parsed;
}

/**
 * E2Eテスト専用のモックモード判定。
 * `MOCK_EXTERNAL_APIS=1` が設定されている場合のみ有効になり、実際のBigQuery呼び出しを行わない。
 * 本番環境で誤って有効化されないよう、値は厳密に "1" のときのみtrueとする。
 */
function isMockExternalApisEnabled(): boolean {
  return process.env.MOCK_EXTERNAL_APIS === "1";
}

/** E2Eテスト用の固定フィクスチャ行（`query-builder.ts` の SEARCH_COLUMNS と対応する形）。 */
const MOCK_SEARCH_ROW = {
  publication_number: "JP2020-000001A",
  application_number: "JP2019-000001",
  country_code: "JP",
  kind_code: "A",
  publication_date: "2020-01-15",
  filing_date: "2019-01-10",
  title_ja: "半導体パッケージの放熱構造",
  abstract_ja:
    "本発明は半導体パッケージにおける放熱構造に関するものであり、放熱性に優れた半導体パッケージを提供することを目的とする。",
  assignees: ["テスト工業株式会社"],
  ipc_codes: ["H01L23/34"],
  cpc_codes: ["H01L23/34"],
  cited_publications: ["JP2015-000123A"],
  total_match_count: 1,
};

const MOCK_ESTIMATED_BYTES = 1_000_000;

let cachedClient: BigQuery | undefined;

/**
 * BigQueryクライアントを遅延初期化して返す。
 * モジュールimport時にはenvへアクセスしない（テストでのimportを壊さないため）。
 */
export function getBigQueryClient(): BigQuery {
  if (cachedClient) return cachedClient;
  const credentials = parseServiceAccountKey(env.GCP_SERVICE_ACCOUNT_KEY);
  cachedClient = new BigQuery({
    projectId: env.GCP_PROJECT_ID,
    credentials,
  });
  return cachedClient;
}

/** dryRun実行でクエリのスキャン見積もりバイト数を取得する（実クエリは実行しない）。 */
export async function estimateQueryBytes(query: BuiltQuery): Promise<number> {
  if (isMockExternalApisEnabled()) {
    return MOCK_ESTIMATED_BYTES;
  }

  const client = getBigQueryClient();
  const [job] = await client.createQueryJob({
    query: query.sql,
    params: query.params,
    dryRun: true,
  });
  const metadata = job.metadata as QueryJobMetadata;
  return Number(metadata.statistics?.query?.totalBytesProcessed ?? 0);
}

/**
 * 検索クエリを実行する。実行前に必ず見積もり→予算チェックを行い、
 * 上限超過時はBigQueryCostLimitErrorを投げて実クエリを実行しない。
 * 時間内に終わらないときはBigQueryTimeoutErrorを投げる。
 */
export async function runSearchQuery<T = Record<string, unknown>>(
  query: BuiltQuery,
): Promise<QueryExecutionResult<T>> {
  if (isMockExternalApisEnabled()) {
    return {
      rows: [MOCK_SEARCH_ROW] as unknown as T[],
      totalBytesProcessed: MOCK_ESTIMATED_BYTES,
    };
  }

  const deadline = Date.now() + QUERY_TIMEOUT_MS;
  // 段階ごとに打ち切る。全体を1つにまとめると、時間切れの後に課金対象のジョブが始まりうる。
  const withinDeadline = <R>(work: Promise<R>) =>
    withTimeout(work, deadline - Date.now(), () => new BigQueryTimeoutError());

  const estimatedBytes = await withinDeadline(estimateQueryBytes(query));
  assertWithinBudget(estimatedBytes, env.BQ_MAX_BYTES_BILLED);

  const [job] = await withinDeadline(
    getBigQueryClient().createQueryJob({
      query: query.sql,
      params: query.params,
      maximumBytesBilled: String(env.BQ_MAX_BYTES_BILLED),
      jobTimeoutMs: Math.max(1, deadline - Date.now()),
    }),
  );
  const [rows] = await withinDeadline(job.getQueryResults());
  const billedBytes = await readBilledBytes(withinDeadline(job.getMetadata()));

  return { rows: rows as T[], totalBytesProcessed: billedBytes ?? estimatedBytes };
}

/**
 * 実際のスキャン量を読む。`createQueryJob` が返す情報は実行開始時点のもので、スキャン量を含まない。
 * 読めなくても、また時間切れでも、課金済みの検索結果を捨てないよう undefined を返す。
 */
async function readBilledBytes(response: Promise<unknown>): Promise<number | undefined> {
  try {
    const [metadata] = (await response) as [QueryJobMetadata];
    const query = metadata.statistics?.query;
    const bytes = query?.totalBytesBilled ?? query?.totalBytesProcessed;
    return bytes === undefined ? undefined : Number(bytes);
  } catch (error: unknown) {
    console.error("BigQuery のスキャン量を取得できませんでした", error);
    return undefined;
  }
}
