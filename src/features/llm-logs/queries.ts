import { and, desc, eq } from "drizzle-orm";
import { llmLogs } from "@/db/schema";

type LlmLogRow = typeof llmLogs.$inferSelect;
export type LlmLogSummary = Pick<LlmLogRow, "id" | "kind" | "model" | "createdAt">;
export type LlmLogPayload = Pick<LlmLogRow, "requestPayload" | "responsePayload">;

const RECENT_LOGS_LIMIT = 50;

/**
 * 案件に紐づくAI（Gemini）送受信ログの見出しを、新しい順に直近 `RECENT_LOGS_LIMIT` 件まで取得する。
 * 本文は1件で数十KBになりうるため含めず、開いたときに `getLlmLogPayload` で取得する。
 */
export async function getLlmLogsByCase(caseId: string): Promise<LlmLogSummary[]> {
  const { db } = await import("@/db/client");
  return db
    .select({
      id: llmLogs.id,
      kind: llmLogs.kind,
      model: llmLogs.model,
      createdAt: llmLogs.createdAt,
    })
    .from(llmLogs)
    .where(eq(llmLogs.caseId, caseId))
    .orderBy(desc(llmLogs.createdAt))
    .limit(RECENT_LOGS_LIMIT);
}

/** ログ1件の送受信内容を取得する。指定した案件のログでなければundefinedを返す。 */
export async function getLlmLogPayload(
  caseId: string,
  logId: string,
): Promise<LlmLogPayload | undefined> {
  const { db } = await import("@/db/client");
  const rows = await db
    .select({ requestPayload: llmLogs.requestPayload, responsePayload: llmLogs.responsePayload })
    .from(llmLogs)
    .where(and(eq(llmLogs.id, logId), eq(llmLogs.caseId, caseId)))
    .limit(1);
  return rows[0];
}
