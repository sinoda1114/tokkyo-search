import {
  ApiError,
  GoogleGenAI,
  type GenerateContentParameters,
  type Schema,
} from "@google/genai";
import { z } from "zod";
import { isMockExternalApisEnabled } from "@/lib/mock-external-apis";
import { env } from "@/lib/env";
import { logLlmCall, type LogLlmCallEntry } from "@/lib/llm-log";
import { withTimeout } from "@/lib/with-timeout";
import { GeminiRequestError, GeminiValidationError } from "./errors";
import { buildAnalysisPrompt, type AnalysisPatentInput } from "./prompts/analysis";
import { buildExpansionPrompt } from "./prompts/expansion";
import {
  analysisResponseSchema,
  analysisResultSchema,
  expansionResponseSchema,
  expansionResultSchema,
  type AnalysisResult,
  type ExpansionResult,
} from "./schemas";

const TEMPERATURE = 0.2;
const RETRY_DELAYS_MS = [1000, 4000];
const REQUEST_TIMEOUT_MS = 60_000;
const SCHEMA_RETRY_NOTE =
  "\n\n直前の出力は指定されたJSONスキーマに厳密に従っていませんでした。指定されたJSONスキーマに厳密に従って、もう一度JSONのみを出力してください。";

const MOCK_EXPANSION_RESULT: ExpansionResult = {
  terms: [
    { type: "synonym", text: "放熱機構", sourceTerm: "放熱構造" },
    { type: "broader", text: "冷却構造", sourceTerm: "放熱構造" },
    { type: "english", text: "heat dissipation structure", sourceTerm: "放熱構造" },
  ],
};

const MOCK_ANALYSIS_RESULT: AnalysisResult = {
  overview: "半導体パッケージの放熱構造に関する発明の概要（E2Eテスト用フィクスチャ）。",
  background: "従来の半導体パッケージは放熱性に課題があった。",
  problem: "放熱効率を高めつつ小型化を両立することが課題である。",
  solution: "放熱部材の形状と配置を工夫することで放熱経路を確保する。",
  effect: "放熱性が向上し、パッケージの信頼性が高まる。",
  keyTerms: ["放熱構造", "半導体パッケージ"],
  searchCandidates: [{ type: "synonym", text: "放熱機構" }],
  citedReferences: ["JP2015-000123A"],
};

let cachedClient: GoogleGenAI | undefined;

function getGeminiClient(): GoogleGenAI {
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return cachedClient;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return "不明なエラー";
}

type LogContext = Pick<LogLlmCallEntry, "kind" | "caseId" | "patentId">;

/** ログの保存に失敗しても、本処理の結果は返す。 */
async function logBestEffort(entry: LogLlmCallEntry): Promise<void> {
  try {
    await logLlmCall(entry);
  } catch (error: unknown) {
    console.error("AI送受信ログの保存に失敗しました", error);
  }
}

/** Geminiへ1回送信し、成否にかかわらず送信内容と応答を1行のログに残す。 */
async function sendOnce(params: GenerateContentParameters, prompt: string, log: LogContext): Promise<string> {
  let responsePayload: string | undefined;
  try {
    const response = await withTimeout(
      getGeminiClient().models.generateContent(params),
      REQUEST_TIMEOUT_MS,
      () => new GeminiRequestError("AIの応答に時間がかかりすぎたため中断しました"),
    );
    responsePayload = response.text;
  } finally {
    await logBestEffort({ ...log, requestPayload: prompt, responsePayload, model: params.model });
  }
  if (!responsePayload) {
    throw new GeminiRequestError("Geminiからのレスポンスが空でした");
  }
  return responsePayload;
}

/**
 * Gemini APIへリクエストを送る。429/5xx相当のエラーは指数バックオフ（1秒→4秒）で
 * 最大2回リトライしてから諦める。
 */
async function requestGeneration(
  prompt: string,
  responseSchema: Schema,
  log: LogContext,
): Promise<string> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await sendOnce(
        {
          model: env.GEMINI_MODEL,
          contents: prompt,
          config: {
            temperature: TEMPERATURE,
            responseMimeType: "application/json",
            responseSchema,
            httpOptions: { timeout: REQUEST_TIMEOUT_MS },
          },
        },
        prompt,
        log,
      );
    } catch (error: unknown) {
      lastError = error;
      const status = error instanceof ApiError ? error.status : undefined;
      const isLastAttempt = attempt === RETRY_DELAYS_MS.length;
      if (isLastAttempt || status === undefined || !isRetryableStatus(status)) {
        break;
      }
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }

  throw new GeminiRequestError(
    `Gemini APIの呼び出しに失敗しました: ${getErrorMessage(lastError)}`,
    { cause: lastError },
  );
}

type ParseResult<T> = { success: true; data: T } | { success: false; error: string };

function parseAndValidate<T>(text: string, schema: z.ZodType<T>): ParseResult<T> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error: unknown) {
    return { success: false, error: getErrorMessage(error) };
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return { success: false, error: parsed.error.message };
  }
  return { success: true, data: parsed.data };
}

/** SDK の `responseSchema` だけでは形が保証されないため、Zod で検証し、合わなければ1回だけ再送する。 */
async function generateStructured<T>(
  prompt: string,
  responseSchema: Schema,
  resultSchema: z.ZodType<T>,
  log: LogContext,
): Promise<T> {
  const firstText = await requestGeneration(prompt, responseSchema, log);
  const firstParsed = parseAndValidate(firstText, resultSchema);
  if (firstParsed.success) {
    return firstParsed.data;
  }

  const secondText = await requestGeneration(`${prompt}${SCHEMA_RETRY_NOTE}`, responseSchema, log);
  const secondParsed = parseAndValidate(secondText, resultSchema);
  if (secondParsed.success) {
    return secondParsed.data;
  }

  console.error("Geminiのレスポンスが期待するJSONスキーマに従っていません", secondParsed.error);
  throw new GeminiValidationError(
    "AIの応答を読み取れませんでした。時間をおいてもう一度お試しください。",
  );
}

export async function generateExpansion(
  terms: string[],
  technicalField?: string,
  caseId?: string,
): Promise<ExpansionResult> {
  if (isMockExternalApisEnabled()) {
    return MOCK_EXPANSION_RESULT;
  }

  return generateStructured(
    buildExpansionPrompt(terms, technicalField),
    expansionResponseSchema,
    expansionResultSchema,
    { kind: "expansion", caseId },
  );
}

/** `caseId` を渡さないと、案件詳細の AI 送受信ログに出ない。 */
export async function analyzePatent(
  patent: AnalysisPatentInput,
  patentId?: string,
  caseId?: string,
): Promise<AnalysisResult> {
  if (isMockExternalApisEnabled()) {
    return MOCK_ANALYSIS_RESULT;
  }

  return generateStructured(
    buildAnalysisPrompt(patent),
    analysisResponseSchema,
    analysisResultSchema,
    { kind: "analysis", patentId, caseId },
  );
}
