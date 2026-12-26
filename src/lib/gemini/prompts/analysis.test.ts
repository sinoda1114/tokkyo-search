import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ANALYSIS_PROMPT_VERSION, buildAnalysisPrompt } from "./analysis";

/** 「厳守事項」の見出しより後の行。本文や項目の説明に同じ語があっても数えないため。 */
function rules(prompt: string): string[] {
  return prompt.slice(prompt.indexOf("\n厳守事項:")).split("\n");
}

describe("buildAnalysisPrompt", () => {
  const basePatent = {
    title: "テスト特許",
    abstract: "要約本文",
    claims: "請求項本文",
  };

  it("title/abstract/claimsを含める", () => {
    const prompt = buildAnalysisPrompt(basePatent);
    expect(prompt).toContain("テスト特許");
    expect(prompt).toContain("要約本文");
    expect(prompt).toContain("請求項本文");
  });

  it("abstractがnullの場合は「未収録」として扱う", () => {
    const prompt = buildAnalysisPrompt({ title: "T", abstract: null, claims: "claims" });
    expect(prompt).toContain("未収録");
  });

  it("claimsがnullの場合は「未収録」として扱う", () => {
    const prompt = buildAnalysisPrompt({ title: "T", abstract: "abstract", claims: null });
    expect(prompt).toContain("未収録");
  });

  it("特許性・新規性・進歩性を断定しない制約を明記する", () => {
    expect(rules(buildAnalysisPrompt(basePatent))).toContain(
      "- 特許性・新規性・進歩性の評価や断定を一切行わないこと。",
    );
  });

  it("推測・補完しない制約を明記する", () => {
    const lines = rules(buildAnalysisPrompt(basePatent));
    expect(lines).toContain("- 本文に書かれていない内容を推測・補完しないこと。");
    expect(lines.join("\n")).toContain("提供された本文に明記されている内容のみを根拠とすること");
  });

  it("本文にない情報はnullとする制約を明記する", () => {
    const prompt = buildAnalysisPrompt(basePatent);
    expect(prompt).toContain("null");
  });

  it("JSON出力のみを指示する", () => {
    const prompt = buildAnalysisPrompt(basePatent);
    expect(prompt).toMatch(/JSON/);
  });

  it("searchCandidatesを短い語に限定する制約とtypeの許容値を明記する", () => {
    const prompt = buildAnalysisPrompt(basePatent);
    expect(prompt).toContain("単語・短いフレーズ");
    for (const type of ["synonym", "broader", "narrower", "material", "function", "effect", "english"]) {
      expect(prompt).toContain(type);
    }
  });

  it("抽出項目をすべて含む", () => {
    const prompt = buildAnalysisPrompt(basePatent);
    for (const field of [
      "overview",
      "background",
      "problem",
      "solution",
      "effect",
      "keyTerms",
      "searchCandidates",
      "citedReferences",
    ]) {
      expect(prompt).toMatch(new RegExp(`^- ${field}: \\S`, "m"));
    }
  });
});

describe("ANALYSIS_PROMPT_VERSION", () => {
  it("プロンプトの文面を変えたら版数も上げる", () => {
    const prompt = buildAnalysisPrompt({ title: "題名", abstract: "要約", claims: "請求項" });
    const hash = createHash("sha256").update(prompt).digest("hex").slice(0, 12);

    // 文面を変えて失敗したときは、版数を上げてから、この組を書き換える。
    expect({ version: ANALYSIS_PROMPT_VERSION, hash }).toEqual({ version: "v2", hash: "0a17d861dc61" });
  });
});
