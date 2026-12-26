/** 検索語1件あたりの上限文字数。極端に長い文字列がそのまま検索語として登録されるのを防ぐ。 */
export const TERM_TEXT_MAX_LENGTH = 100;

/** 送る文字数に応じて課金されるため、AI 展開へ一度に送る検索語の件数を抑える。 */
export const EXPANSION_MAX_TERMS = 50;
