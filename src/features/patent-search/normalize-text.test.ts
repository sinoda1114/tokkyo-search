import { describe, expect, it } from "vitest";
import { normalizeForMatch } from "./normalize-text";

describe("normalizeForMatch", () => {
  // 期待値は NORMALIZE_AND_CASEFOLD(文字列, NFKC) の結果。
  it.each([
    ["ＬＥＤ", "led"],
    ["ﾎｳﾈﾂ", "ホウネツ"],
    ["ΔΣ", "δσ"],
    ["ΔΣ変調", "δσ変調"],
    ["Straße", "strasse"],
    ["STRAẞE", "strasse"],
  ])("%s を、SQL 側と同じ %s にする", (text, expected) => {
    expect(normalizeForMatch(text)).toBe(expected);
  });
});
