"use client";

import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { Paragraph } from "@heroui/react";
import { loadLlmLogPayload } from "@/features/llm-logs/actions";
import type { LlmLogPayload } from "@/features/llm-logs/queries";

const LOAD_ERROR_MESSAGE = "内容を取得できませんでした。閉じてからもう一度開いてください。";

interface LlmLogDetailsProps {
  caseId: string;
  logId: string;
}

export function LlmLogDetails({ caseId, logId }: LlmLogDetailsProps) {
  const [payload, setPayload] = useState<LlmLogPayload | null>(null);
  const [hasError, setHasError] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleToggle(isOpen: boolean) {
    if (!isOpen || payload || isPending) {
      return;
    }
    setHasError(false);
    startTransition(async () => {
      try {
        const loaded = await loadLlmLogPayload(caseId, logId);
        setPayload(loaded);
        setHasError(loaded === null);
      } catch {
        setHasError(true);
      }
    });
  }

  // 画面の準備が終わる前に開かれると `onToggle` が届かないため、準備ができた時点でも確かめる。
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const loadIfAlreadyOpen = useEffectEvent(() => handleToggle(detailsRef.current?.open ?? false));
  useEffect(() => loadIfAlreadyOpen(), []);

  return (
    <details ref={detailsRef} onToggle={(event) => handleToggle(event.currentTarget.open)}>
      <summary className="cursor-pointer select-none">送受信の内容</summary>
      <div className="mt-2 flex flex-col gap-3" aria-live="polite">
        {hasError ? <Paragraph size="sm">{LOAD_ERROR_MESSAGE}</Paragraph> : null}
        {!payload && !hasError ? (
          <Paragraph size="sm" color="muted">
            読み込んでいます…
          </Paragraph>
        ) : null}
        {payload ? (
          <>
            <PayloadText label="送信内容（プロンプト）" text={payload.requestPayload} />
            <PayloadText
              label="受信内容（応答）"
              text={payload.responsePayload ?? "応答なし（エラー等）"}
            />
          </>
        ) : null}
      </div>
    </details>
  );
}

function PayloadText({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <Paragraph size="sm" color="muted">
        {label}
      </Paragraph>
      <pre className="max-h-64 overflow-auto rounded-[var(--radius)] bg-[var(--muted-bg,#f5f5f5)] p-2 whitespace-pre-wrap">
        {text}
      </pre>
    </div>
  );
}
