import { describe, expect, it } from "vitest";
import { parseSavedConditions } from "./saved-conditions";

describe("parseSavedConditions", () => {
  it("保存された条件をそのまま読む", () => {
    const conditions = {
      dateFrom: "2020-01-01",
      dateTo: "2020-12-31",
      termGroups: [["放熱", "冷却"], ["半導体"]],
      searchClaims: true,
      assignee: "テスト工業",
      ipcPrefix: "H01L",
      totalMatchCount: 12,
    };
    expect(parseSavedConditions(conditions)).toEqual(conditions);
  });

  it("グループ化する前の検索語を、ORでつないだ1つのグループとして読む", () => {
    expect(parseSavedConditions({ terms: ["半導体", "放熱構造"] }).termGroups).toEqual([
      ["半導体", "放熱構造"],
    ]);
  });

  it.each([null, "文字列", {}, { dateFrom: 1, terms: [1], termGroups: "x" }])(
    "読めない値 %j は未設定として扱う",
    (value) => {
      expect(Object.values(parseSavedConditions(value)).filter((v) => v !== undefined)).toEqual([]);
    },
  );
});
