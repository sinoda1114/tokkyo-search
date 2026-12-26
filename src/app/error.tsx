"use client";

import { Alert, Button, Heading, Link } from "@heroui/react";

interface ErrorPageProps {
  retry: () => void;
}

export default function ErrorPage({ retry }: ErrorPageProps) {
  return (
    <div className="flex flex-col gap-4">
      <Heading level={1}>画面を表示できませんでした</Heading>
      <Alert status="danger">
        <Alert.Content>
          <Alert.Description>
            一時的な問題の可能性があります。時間をおいてもう一度お試しください。
          </Alert.Description>
        </Alert.Content>
      </Alert>
      <div className="flex items-center gap-4">
        <Button type="button" variant="primary" onPress={retry}>
          もう一度読み込む
        </Button>
        <Link href="/cases">案件一覧へ戻る</Link>
      </div>
    </div>
  );
}
