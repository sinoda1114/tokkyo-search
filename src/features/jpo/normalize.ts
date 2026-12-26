/** 特許情報取得 API は、出願番号を「西暦4桁＋年間通番6桁」の10桁で受け付ける（利用の手引き 第1.4版）。 */

const FULLWIDTH_DIGIT_OFFSET = "０".charCodeAt(0) - "0".charCodeAt(0);

const HYPHEN_LIKE_CHARS_PATTERN = /[-‐‑‒–—―−－ー]/g;
const WHITESPACE_CHARS_PATTERN = /[\s　]/g;
const APPLICATION_NUMBER_PREFIX_PATTERN = /^特願/;
const APPLICATION_NUMBER_SUFFIX_PATTERN = /号$/;
const APPLICATION_NUMBER_LENGTH = 10;
const MIN_VALID_APPLICATION_YEAR = 1990;

function toHalfWidthDigits(input: string): string {
  return input.replace(/[０-９]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - FULLWIDTH_DIGIT_OFFSET),
  );
}

export function normalizeApplicationNumber(input: string): string {
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new Error(`出願番号が空です: "${String(input)}"`);
  }

  let normalized = toHalfWidthDigits(input);
  normalized = normalized.replace(WHITESPACE_CHARS_PATTERN, "");
  normalized = normalized.replace(APPLICATION_NUMBER_PREFIX_PATTERN, "");
  normalized = normalized.replace(HYPHEN_LIKE_CHARS_PATTERN, "");
  normalized = normalized.replace(APPLICATION_NUMBER_SUFFIX_PATTERN, "");

  if (!/^\d+$/.test(normalized)) {
    throw new Error(`出願番号の形式が不正です（数字以外の文字が含まれています）: "${input}"`);
  }

  if (normalized.length !== APPLICATION_NUMBER_LENGTH) {
    throw new Error(
      `出願番号の形式が不正です（西暦4桁+通番6桁の${APPLICATION_NUMBER_LENGTH}桁である必要があります）: "${input}" → "${normalized}"`,
    );
  }

  const year = Number(normalized.slice(0, 4));
  const maxValidYear = new Date().getFullYear() + 1;
  if (year < MIN_VALID_APPLICATION_YEAR || year > maxValidYear) {
    throw new Error(`出願番号の年部分が不正です: "${input}" → 年="${year}"`);
  }

  return normalized;
}
