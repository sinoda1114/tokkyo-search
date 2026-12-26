/**
 * 大文字と小文字、全角と半角の違いを無視して照合するための正規化。
 * SQL 側の `NORMALIZE_AND_CASEFOLD(列, NFKC)` と対になっており、検索語にはこちらを使う。
 */
export function normalizeForMatch(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}
