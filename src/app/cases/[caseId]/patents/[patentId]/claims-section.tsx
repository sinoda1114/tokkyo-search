"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Heading, Paragraph, Spinner } from "@heroui/react";
import { loadClaims } from "@/features/patents/actions";

const FETCH_ERROR_MESSAGE = "請求項の取得に失敗しました。時間をおいてもう一度お試しください。";

interface ClaimsSectionProps {
  patentId: string;
  initialClaimsText: string | null;
}

/**
 * 請求項セクション。
 * `claimsText` が未取得の場合はボタンを表示し、押下時にServer Action経由で
 * BigQueryから請求項全文を取得する（取得成功時はDB側にもキャッシュされる）。
 *
 * 請求項が新たに取得できた場合は `router.refresh()` でページのServer Component部分
 * （`page.tsx`）を再取得する。これにより兄弟コンポーネントの `AnalysisSection` が
 * 最新の `hasClaimsText` を受け取り、「請求項を含めて解析し直せます」の案内を出せるようになる。
 */
export function ClaimsSection({ patentId, initialClaimsText }: ClaimsSectionProps) {
  const router = useRouter();
  const [claimsText, setClaimsText] = useState(initialClaimsText);
  const [hasFetched, setHasFetched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleFetchClaims() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await loadClaims(patentId);
        if (!result.ok) {
          setError(result.message);
          return;
        }
        setClaimsText(result.claimsText);
        setHasFetched(true);
        if (result.claimsText) {
          router.refresh();
        }
      } catch {
        setError(FETCH_ERROR_MESSAGE);
      }
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--border)] p-4">
      <Heading level={2}>請求項</Heading>

      {claimsText ? (
        <Paragraph className="whitespace-pre-wrap">{claimsText}</Paragraph>
      ) : isPending ? (
        <div className="flex items-center gap-2" aria-live="polite" aria-busy={isPending}>
          <Spinner size="sm" />
          <Paragraph color="muted">請求項を取得しています…</Paragraph>
        </div>
      ) : hasFetched ? (
        <Alert status="warning">
          <Alert.Content>
            <Alert.Description>
              請求項データが見つかりませんでした。データソース（Google Patents Public
              Data）に日本国特許の請求項全文が収録されていないためです（要約は別途取得済み）。全文は下部の「Google
              Patentsで開く」リンクから確認できる場合があります。
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : (
        <>
          {error ? (
            <Alert status="danger">
              <Alert.Content>
                <Alert.Description>{error}</Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}
          <Button type="button" variant="secondary" size="sm" onPress={handleFetchClaims}>
            請求項を取得
          </Button>
        </>
      )}
    </section>
  );
}
