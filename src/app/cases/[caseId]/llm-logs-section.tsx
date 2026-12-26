import { Heading, Paragraph } from "@heroui/react";
import type { LlmLogSummary } from "@/features/llm-logs/queries";
import { LLM_LOG_KIND_LABELS } from "@/features/llm-logs/labels";
import { formatDateTime } from "@/lib/format";
import { LlmLogDetails } from "./llm-log-details";

interface LlmLogsSectionProps {
  caseId: string;
  logs: LlmLogSummary[];
}

/**
 * 案件詳細ページに表示する「AI送受信ログ」セクション。
 * `getLlmLogsByCase` で取得した直近ログ一覧を、送受信内容は開いたときに読み込む。
 */
export function LlmLogsSection({ caseId, logs }: LlmLogsSectionProps) {
  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--border)] p-4">
      <Heading level={2}>AI送受信ログ</Heading>
      {logs.length === 0 ? (
        <Paragraph color="muted">まだAIへの送受信履歴はありません。</Paragraph>
      ) : (
        <ul className="flex flex-col gap-2">
          {logs.map((log) => (
            <li
              key={log.id}
              className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] p-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-medium">{LLM_LOG_KIND_LABELS[log.kind]}</span>
                <span className="text-[var(--muted,gray)]">{log.model}</span>
                <span className="text-[var(--muted,gray)]">{formatDateTime(log.createdAt)}</span>
              </div>
              <LlmLogDetails caseId={caseId} logId={log.id} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
