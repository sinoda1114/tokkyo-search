"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Heading, Label, TextArea, TextField } from "@heroui/react";
import { addSearchTerms } from "@/features/search-terms/actions";
import { describeSavedTerms } from "@/features/search-terms/save-result-message";

interface AddTermsFormProps {
  caseId: string;
}

const SAVE_ERROR_MESSAGE = "検索語の登録に失敗しました。もう一度お試しください。";

/** カンマ・読点・改行区切りの入力を検索語の配列に分割する。 */
function splitTerms(raw: string): string[] {
  return raw
    .split(/[,，、､\n]/)
    .map((term) => term.trim())
    .filter((term) => term.length > 0);
}

interface AddTermsMessage {
  type: "success" | "error";
  text: string;
}

export function AddTermsForm({ caseId }: AddTermsFormProps) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<AddTermsMessage | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit() {
    const terms = splitTerms(value);
    if (terms.length === 0) {
      setMessage({ type: "error", text: "検索語を入力してください。" });
      return;
    }

    startTransition(async () => {
      try {
        const result = await addSearchTerms(caseId, terms);
        setMessage({
          type: result.tooLongTerms.length > 0 ? "error" : "success",
          text: describeSavedTerms(result),
        });
        setValue(result.tooLongTerms.join("\n"));
        router.refresh();
      } catch {
        setMessage({ type: "error", text: SAVE_ERROR_MESSAGE });
      }
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--border)] p-4">
      <Heading level={2}>検索語を登録</Heading>
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>入力前にご確認ください</Alert.Title>
          <Alert.Description>
            未公開発明の核心部分・秘密情報はこのシステムに入力しないでください。
          </Alert.Description>
        </Alert.Content>
      </Alert>

      <TextField value={value} onChange={setValue}>
        <Label>検索語（カンマ・読点・改行区切りで複数入力可）</Label>
        <TextArea rows={4} placeholder="例: 半導体, 放熱構造" />
      </TextField>

      <div aria-live="polite">
        {message ? (
          <Alert status={message.type === "error" ? "danger" : "success"}>
            <Alert.Content>
              <Alert.Description>{message.text}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : null}
      </div>

      <div className="flex justify-end">
        <Button type="button" variant="primary" onPress={handleSubmit} isDisabled={isPending}>
          {isPending ? "登録中…" : "検索語を登録"}
        </Button>
      </div>
    </section>
  );
}
