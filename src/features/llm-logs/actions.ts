"use server";

import { getLlmLogPayload, type LlmLogPayload } from "./queries";

/** AI送受信ログを開いたときに、その1件の本文を取得するServer Action。 */
export async function loadLlmLogPayload(
  caseId: string,
  logId: string,
): Promise<LlmLogPayload | null> {
  return (await getLlmLogPayload(caseId, logId)) ?? null;
}
