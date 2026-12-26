import { describe, expect, it } from "vitest";
import { buildClaimsLookupQuery, buildSearchQuery, RESULT_LIMIT } from "./query-builder";
import type { SearchConditions } from "./query-builder";

const baseConditions: SearchConditions = {
  dateFrom: "2000-01-01",
  dateTo: "2024-12-31",
  termGroups: [["半導体"]],
};

describe("buildSearchQuery", () => {
  describe("date range guard (partition pruning)", () => {
    it("throws when dateFrom is missing", () => {
      expect(() =>
        buildSearchQuery("proj", "patents_jp", { ...baseConditions, dateFrom: "" }),
      ).toThrow(Error);
    });

    it("throws when dateTo is missing", () => {
      expect(() =>
        buildSearchQuery("proj", "patents_jp", { ...baseConditions, dateTo: "" }),
      ).toThrow(Error);
    });

    it("throws when dateFrom has an invalid format", () => {
      expect(() =>
        buildSearchQuery("proj", "patents_jp", { ...baseConditions, dateFrom: "2000/01/01" }),
      ).toThrow(Error);
    });

    it("throws when dateTo has an invalid format", () => {
      expect(() =>
        buildSearchQuery("proj", "patents_jp", { ...baseConditions, dateTo: "not-a-date" }),
      ).toThrow(Error);
    });

    it("throws when dateFrom is after dateTo", () => {
      expect(() =>
        buildSearchQuery("proj", "patents_jp", {
          ...baseConditions,
          dateFrom: "2024-12-31",
          dateTo: "2000-01-01",
        }),
      ).toThrow(Error);
    });

    it("allows dateFrom equal to dateTo", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        dateFrom: "2020-01-01",
        dateTo: "2020-01-01",
      });
      expect(result.params.dateFrom).toBe("2020-01-01");
    });

    it("includes DATE-cast bounds in the SQL when dates are valid", () => {
      const result = buildSearchQuery("proj", "patents_jp", baseConditions);
      expect(result.sql).toContain("publication_date >= DATE(@dateFrom)");
      expect(result.sql).toContain("publication_date <= DATE(@dateTo)");
      expect(result.params.dateFrom).toBe("2000-01-01");
      expect(result.params.dateTo).toBe("2024-12-31");
    });
  });

  describe("termGroups guard", () => {
    it("throws when termGroups is an empty array", () => {
      expect(() =>
        buildSearchQuery("proj", "patents_jp", { ...baseConditions, termGroups: [] }),
      ).toThrow(Error);
    });

    it("throws when termGroups only contains empty groups", () => {
      expect(() =>
        buildSearchQuery("proj", "patents_jp", { ...baseConditions, termGroups: [[], ["  ", ""]] }),
      ).toThrow(Error);
    });

    it("drops empty groups but keeps groups that still have terms", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [["半導体"], [], ["放熱構造"]],
      });
      expect(result.params.pattern0).toBe("半導体");
      expect(result.params.pattern1).toBe("放熱構造");
      expect(result.params.pattern2).toBeUndefined();
    });
  });

  describe("AND-of-OR grouping", () => {
    it("builds a single OR pattern for a single group (backward compatible with plain OR search)", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [["半導体", "パッケージ"]],
      });
      expect(result.params.pattern0).toBe("(半導体|パッケージ)");
      expect(result.params.pattern1).toBeUndefined();
      // 単一グループのときはAND結合が1個だけなので、グループ間ANDの余計な括弧は増えない。
      expect(result.sql.match(/REGEXP_CONTAINS\(NORMALIZE_AND_CASEFOLD\(title_ja, NFKC\), @pattern0\)/g)).toHaveLength(1);
    });

    it("builds one pattern parameter per group and ANDs the group clauses together", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [
          ["放熱", "冷却", "ヒートシンク"],
          ["半導体パッケージ", "電子部品"],
        ],
      });
      expect(result.params.pattern0).toBe("(放熱|冷却|ヒートシンク)");
      expect(result.params.pattern1).toBe("(半導体パッケージ|電子部品)");

      const where = result.sql.slice(result.sql.indexOf("\nWHERE ") + 7, result.sql.indexOf("\nORDER BY"));
      const topLevel = where.split("\n  AND ");
      expect(topLevel.filter((clause) => clause.includes("@pattern0"))).toHaveLength(1);
      expect(topLevel.filter((clause) => clause.includes("@pattern1"))).toHaveLength(1);
      expect(topLevel.some((c) => c.includes("@pattern0") && c.includes("@pattern1"))).toBe(false);
    });

    it("each group clause checks title/abstract (and optionally claims) independently", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [["A"], ["B"]],
        searchClaims: true,
      });
      expect(result.sql).toContain("REGEXP_CONTAINS(NORMALIZE_AND_CASEFOLD(title_ja, NFKC), @pattern0)");
      expect(result.sql).toContain("REGEXP_CONTAINS(NORMALIZE_AND_CASEFOLD(abstract_ja, NFKC), @pattern0)");
      expect(result.sql).toContain("REGEXP_CONTAINS(NORMALIZE_AND_CASEFOLD(claims_ja, NFKC), @pattern0)");
      expect(result.sql).toContain("REGEXP_CONTAINS(NORMALIZE_AND_CASEFOLD(title_ja, NFKC), @pattern1)");
      expect(result.sql).toContain("REGEXP_CONTAINS(NORMALIZE_AND_CASEFOLD(abstract_ja, NFKC), @pattern1)");
      expect(result.sql).toContain("REGEXP_CONTAINS(NORMALIZE_AND_CASEFOLD(claims_ja, NFKC), @pattern1)");
    });
  });

  describe("表記のゆれ", () => {
    it("大文字と小文字、全角と半角だけが違う語を同じ語として扱う", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [["LED", "led", "ＬＥＤ", "ﾚﾝｽﾞ"]],
        assignee: "Ｔｅｓｔ Corp",
        ipcPrefix: "h01l",
      });
      expect(result.params).toMatchObject({
        pattern0: "(led|レンズ)",
        assignee: "test corp",
        ipcPrefix: "H01L",
      });
    });
  });

  describe("regex escaping", () => {
    it("escapes regex special characters so terms are matched literally", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [["A.B(C)"]],
      });
      expect(result.params.pattern0).toBe("a\\.b\\(c\\)");
    });

    it("joins multiple escaped terms within a group with a regex alternation", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [["半導体", "A+B"]],
      });
      expect(result.params.pattern0).toBe("(半導体|a\\+b)");
    });

    it("trims whitespace and drops blank terms before building the pattern", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [[" 半導体 ", ""]],
      });
      expect(result.params.pattern0).toBe("半導体");
    });
  });

  describe("searchClaims branching", () => {
    it("does not reference claims_ja unless claims search is requested", () => {
      const result = buildSearchQuery("proj", "patents_jp", baseConditions);
      expect(result.sql).not.toContain("claims_ja");
    });

    it("searches claims_ja when explicitly requested", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        searchClaims: true,
      });
      expect(result.sql).toContain(
        "REGEXP_CONTAINS(NORMALIZE_AND_CASEFOLD(claims_ja, NFKC), @pattern0)",
      );
    });

    it("never selects claims_ja to keep scan cost minimal", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        searchClaims: true,
      });
      const selectClause = result.sql.slice(0, result.sql.indexOf("FROM"));
      expect(selectClause).not.toContain("claims_ja");
    });
  });

  describe("identifier validation", () => {
    it("throws when projectId contains invalid characters", () => {
      expect(() => buildSearchQuery("proj`; DROP TABLE x; --", "patents_jp", baseConditions)).toThrow(
        Error,
      );
    });

    it("throws when dataset contains invalid characters", () => {
      expect(() => buildSearchQuery("proj", "patents_jp`.evil", baseConditions)).toThrow(Error);
    });

    it("builds a fully-qualified table reference for valid identifiers", () => {
      const result = buildSearchQuery("my-project_1", "patents_jp", baseConditions);
      expect(result.sql).toContain("FROM `my-project_1.patents_jp.publications`");
    });
  });

  describe("select columns, total count, and ordering", () => {
    it("selects only search-safe columns, orders by date, and caps results", () => {
      const result = buildSearchQuery("proj", "patents_jp", baseConditions);
      for (const column of [
        "publication_number",
        "application_number",
        "country_code",
        "kind_code",
        "publication_date",
        "filing_date",
        "title_ja",
        "abstract_ja",
        "assignees",
        "ipc_codes",
        "cpc_codes",
        "cited_publications",
      ]) {
        expect(result.sql).toContain(column);
      }
      expect(result.sql).toContain("ORDER BY publication_date DESC");
      expect(result.sql).toContain(`LIMIT ${RESULT_LIMIT}`);
    });

    it("includes a COUNT(*) OVER() window column so the total hit count is available without a second query", () => {
      const result = buildSearchQuery("proj", "patents_jp", baseConditions);
      expect(result.sql).toContain("COUNT(*) OVER() AS total_match_count");
      // ウィンドウ関数はLIMIT適用前の全体件数を返すため、SELECT句（対象テーブルの`\nFROM`より前）に置く。
      // `ipc_codes`のARRAY(SELECT ... FROM UNNEST(...))というネストしたFROMと混同しないよう改行付きで探す。
      const selectClause = result.sql.slice(0, result.sql.indexOf("\nFROM"));
      expect(selectClause).toContain("total_match_count");
    });
  });

  describe("optional filters", () => {
    it("matches assignees by literal substring without LIKE ... ESCAPE, which BigQuery rejects", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        assignee: " A_B%工業\\ ",
      });
      expect(result.sql).toContain(
        "EXISTS (SELECT 1 FROM UNNEST(assignees) AS a WHERE STRPOS(NORMALIZE_AND_CASEFOLD(a, NFKC), @assignee) > 0)",
      );
      expect(result.sql).not.toMatch(/\bESCAPE\b/i);
      expect(result.params.assignee).toBe("a_b%工業\\");
    });

    it("omits the assignee filter when assignee is not provided", () => {
      const result = buildSearchQuery("proj", "patents_jp", baseConditions);
      expect(result.sql).not.toContain("@assignee");
      expect(result.params.assignee).toBeUndefined();
    });

    it("adds an IPC prefix filter param when ipcPrefix is provided", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        ipcPrefix: "H01L",
      });
      expect(result.sql).toContain("@ipcPrefix");
      expect(result.params.ipcPrefix).toBe("H01L");
    });

    it("omits the IPC filter when ipcPrefix is not provided", () => {
      const result = buildSearchQuery("proj", "patents_jp", baseConditions);
      expect(result.sql).not.toContain("@ipcPrefix");
      expect(result.params.ipcPrefix).toBeUndefined();
    });
  });

  describe("parameterization", () => {
    it("never inlines raw term text into the SQL string", () => {
      const result = buildSearchQuery("proj", "patents_jp", {
        ...baseConditions,
        termGroups: [["絶対に埋め込まれないはずの語"]],
      });
      expect(result.sql).not.toContain("絶対に埋め込まれないはずの語");
    });
  });
});

describe("buildClaimsLookupQuery", () => {
  it("selects only claims_ja for a single publication_number", () => {
    const result = buildClaimsLookupQuery("proj", "patents_jp", "JP2020-123456A");
    expect(result.sql).toContain("SELECT claims_ja");
    expect(result.sql).toContain("FROM `proj.patents_jp.publications`");
    expect(result.sql).toContain("WHERE publication_number = @publicationNumber");
    expect(result.params.publicationNumber).toBe("JP2020-123456A");
  });

  it("throws when publicationNumber is empty", () => {
    expect(() => buildClaimsLookupQuery("proj", "patents_jp", "")).toThrow(Error);
  });

  it("throws when identifiers are invalid", () => {
    expect(() => buildClaimsLookupQuery("proj`; --", "patents_jp", "JP1")).toThrow(Error);
  });
});
