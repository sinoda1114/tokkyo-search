import { Heading, Link, Paragraph } from "@heroui/react";

export default function NotFound() {
  return (
    <div className="flex flex-col gap-4">
      <Heading level={1}>ページが見つかりません</Heading>
      <Paragraph color="muted">URL が間違っているか、案件が削除された可能性があります。</Paragraph>
      <Link href="/cases">案件一覧へ戻る</Link>
    </div>
  );
}
