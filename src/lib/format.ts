/** 画面の日時と日付の基準。サーバー（UTC）とブラウザで結果が変わらないよう固定する。 */
export const DISPLAY_TIME_ZONE = "Asia/Tokyo";

const BYTES_PER_GIB = 1024 ** 3;

/** 実行環境の時間帯によらず日本時間で表示する。Vercel は UTC で動く。 */
export function formatDateTime(value: Date): string {
  return value.toLocaleString("ja-JP", { timeZone: DISPLAY_TIME_ZONE });
}

export function formatBytesBilled(bytes: number | null | undefined, fallback = "不明"): string {
  if (bytes === null || bytes === undefined) {
    return fallback;
  }
  return `${(bytes / BYTES_PER_GIB).toFixed(3)} GB`;
}
