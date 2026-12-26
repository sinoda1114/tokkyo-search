import { nanoid } from "nanoid";
import { ne, sql } from "drizzle-orm";
import { patentAnalyses } from "@/db/schema";
import { env } from "@/lib/env";
import { getPatentById } from "@/features/patents/queries";
import { analyzePatent } from "@/lib/gemini/client";
import { GeminiRequestError, GeminiValidationError } from "@/lib/gemini/errors";
import { ANALYSIS_PROMPT_VERSION } from "@/lib/gemini/prompts/analysis";
import type { AnalysisResult } from "@/lib/gemini/schemas";

const TITLE_FALLBACK = "（名称不明）";
const NOT_FOUND_MESSAGE = "特許が見つかりません";
const UNKNOWN_ERROR_MESSAGE = "不明なエラーが発生しました";

export interface AnalysisErrorResult {
  status: "error";
  errorMessage: string;
}

function isGeminiError(error: unknown): error is GeminiRequestError | GeminiValidationError {
  return error instanceof GeminiRequestError || error instanceof GeminiValidationError;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return UNKNOWN_ERROR_MESSAGE;
}

/**
 * `patentAnalyses` へupsertする（`patentId` UNIQUE制約を使い、同一特許の解析結果は常に1件に保つ）。
 * 解析結果は全案件で共有されるため、失敗で保存済みの成功結果を上書きしない。
 */
async function upsertAnalysis(
  patentId: string,
  values: { status: "success" | "error"; result: AnalysisResult | null; errorMessage: string | null },
): Promise<void> {
  const { db } = await import("@/db/client");
  await db
    .insert(patentAnalyses)
    .values({
      id: nanoid(),
      patentId,
      model: env.GEMINI_MODEL,
      promptVersion: ANALYSIS_PROMPT_VERSION,
      result: values.result,
      status: values.status,
      errorMessage: values.errorMessage,
    })
    .onConflictDoUpdate({
      target: patentAnalyses.patentId,
      set: {
        model: env.GEMINI_MODEL,
        promptVersion: ANALYSIS_PROMPT_VERSION,
        result: sql`excluded.result`,
        status: sql`excluded.status`,
        errorMessage: sql`excluded.error_message`,
      },
      setWhere: values.status === "error" ? ne(patentAnalyses.status, "success") : undefined,
    });
}

export async function getOrRunAnalysis(
  patentId: string,
  force = false,
  caseId?: string,
): Promise<AnalysisResult | AnalysisErrorResult> {
  if (!force) {
    const { getAnalysisByPatentId } = await import("./queries");
    const existing = await getAnalysisByPatentId(patentId);
    if (existing && existing.status === "success" && existing.result) {
      return existing.result;
    }
  }

  const patent = await getPatentById(patentId);
  if (!patent) {
    return { status: "error", errorMessage: NOT_FOUND_MESSAGE };
  }

  try {
    const result = await analyzePatent(
      {
        title: patent.title ?? TITLE_FALLBACK,
        abstract: patent.abstract,
        claims: patent.claimsText,
      },
      patentId,
      caseId,
    );

    await upsertAnalysis(patentId, { status: "success", result, errorMessage: null });
    return result;
  } catch (error: unknown) {
    if (!isGeminiError(error)) {
      throw error;
    }
    const errorMessage = getErrorMessage(error);
    await upsertAnalysis(patentId, { status: "error", result: null, errorMessage });
    return { status: "error", errorMessage };
  }
}
