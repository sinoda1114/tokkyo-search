/** BigQuery の DATE 型は、文字列のほか `{ value: string }` で返ることがある。 */
export type BigQueryDateLike = string | { value: string } | null | undefined;

export function normalizeBigQueryDate(value: BigQueryDateLike): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.value;
}
