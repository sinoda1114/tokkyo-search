/**
 * 検索実行フォームのバリデーションスキーマ。
 * APIルート（サーバー）とフォームコンポーネント（クライアント）の双方から参照し、
 * 「日付逆転を弾かない」「サーバーとクライアントで判定がずれる」といった不整合を防ぐ。
 */
import { z } from "zod";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const optionalNonEmptyString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

/** これより古い日付は入力の誤りとみなす。 */
const EARLIEST_DATE = "1900-01-01";
const LATEST_TIME_ZONE_OFFSET_MS = 14 * 60 * 60 * 1000;

/** 2024-02-31 のような、存在しない日付を除く。 */
function isExistingDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** 利用者の時間帯は分からないため、世界で最も日付が進んでいる地域（UTC+14）でも未来になる日だけを未来とみなす。 */
function isFutureDate(value: string): boolean {
  return value > new Date(Date.now() + LATEST_TIME_ZONE_OFFSET_MS).toISOString().slice(0, 10);
}

function dateField(label: string) {
  return z
    .string()
    .trim()
    .min(1, `${label}を指定してください`)
    .regex(DATE_PATTERN, `${label}の形式が不正です（YYYY-MM-DD）`)
    .refine((value) => !DATE_PATTERN.test(value) || isExistingDate(value), {
      message: `${label}に存在しない日付が指定されています`,
    })
    .refine((value) => !DATE_PATTERN.test(value) || value >= EARLIEST_DATE, {
      message: `${label}は1900年以降の日付を指定してください`,
    })
    .refine((value) => !DATE_PATTERN.test(value) || !isFutureDate(value), {
      message: `${label}に未来の日付は指定できません`,
    });
}

export const searchRequestSchema = z
  .object({
    termIds: z.array(z.string().trim().min(1)).min(1, "検索語を1件以上選択してください"),
    dateFrom: dateField("検索対象期間の開始日"),
    dateTo: dateField("検索対象期間の終了日"),
    searchClaims: z.boolean().optional(),
    assignee: optionalNonEmptyString,
    ipcPrefix: optionalNonEmptyString,
  })
  .refine((data) => !DATE_PATTERN.test(data.dateFrom) || !DATE_PATTERN.test(data.dateTo) || data.dateFrom <= data.dateTo, {
    message: "検索対象期間の終了日は開始日以降の日付を指定してください",
    path: ["dateTo"],
  });

export type SearchRequestInput = z.input<typeof searchRequestSchema>;
export type SearchRequestOutput = z.infer<typeof searchRequestSchema>;

/** ZodErrorをフィールド名 → 最初のエラーメッセージ のマップへ変換する。 */
export function collectFieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in result)) {
      result[key] = issue.message;
    }
  }
  return result;
}
