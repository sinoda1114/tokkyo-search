"use server";

import { z } from "zod";
import { nanoid } from "nanoid";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cases, llmLogs } from "@/db/schema";
import type { ActionResult } from "@/lib/action-result";

const MEMO_MAX_LENGTH = 5000;
const INVALID_INPUT_MESSAGE = "入力内容が正しくありません。";
const CASE_NOT_FOUND_MESSAGE = "案件が見つかりません。すでに削除された可能性があります。";
const CREATE_ERROR_MESSAGE = "案件を作成できませんでした。時間をおいてもう一度お試しください。";

const createCaseSchema = z.object({
  name: z.string().trim().min(1, "案件名を入力してください").max(200, "案件名は200文字以内で入力してください"),
  referenceNumber: z.string().trim().max(100, "管理番号は100文字以内で入力してください").optional(),
  technicalField: z.string().trim().max(100, "技術分野は100文字以内で入力してください").optional(),
  memo: z.string().trim().max(MEMO_MAX_LENGTH, `メモは${MEMO_MAX_LENGTH}文字以内で入力してください`).optional(),
});

const updateMemoSchema = z.string().trim().max(MEMO_MAX_LENGTH, `メモは${MEMO_MAX_LENGTH}文字以内で入力してください`);

// 案件名・管理番号・技術分野の編集は作成時と同じ制約を課す（メモは対象外＝updateCaseMemoの担当）。
const updateCaseSchema = createCaseSchema.omit({ memo: true });

export interface CreateCaseFormState {
  errors?: {
    name?: string[];
    referenceNumber?: string[];
    technicalField?: string[];
    memo?: string[];
  };
  /** 入力内容以外の理由（DB の障害など）で作成できなかったときの説明。 */
  formError?: string;
  values?: {
    name: string;
    referenceNumber: string;
    technicalField: string;
    memo: string;
  };
}

function readField(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

/**
 * 案件作成フォームのServer Action。
 * Zodバリデーション → DB保存 → 作成した案件の詳細ページへredirect。
 * `@/db/client` は呼び出し時に遅延インポートする（他featureの`llm-log.ts`と同じパターン）。
 */
export async function createCase(
  _prevState: CreateCaseFormState,
  formData: FormData,
): Promise<CreateCaseFormState> {
  const raw = {
    name: readField(formData, "name"),
    referenceNumber: readField(formData, "referenceNumber"),
    technicalField: readField(formData, "technicalField"),
    memo: readField(formData, "memo"),
  };

  const parsed = createCaseSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      errors: parsed.error.flatten().fieldErrors,
      values: raw,
    };
  }

  const id = nanoid();
  try {
    const { db } = await import("@/db/client");
    await db.insert(cases).values({
      id,
      name: parsed.data.name,
      referenceNumber: parsed.data.referenceNumber || null,
      technicalField: parsed.data.technicalField || null,
      memo: parsed.data.memo || null,
    });
  } catch (error: unknown) {
    console.error("案件の作成に失敗しました", error);
    return { formError: CREATE_ERROR_MESSAGE, values: raw };
  }

  redirect(`/cases/${id}`);
}

/**
 * 案件メモをインライン編集で更新する。フォーム送信ではなくClient Componentから
 * 直接呼び出す想定（FormDataを介さずcaseIdとmemoを受け取る）。
 */
export async function updateCaseMemo(
  caseId: string,
  memo: string,
): Promise<ActionResult<{ memo: string | null }>> {
  const parsed = updateMemoSchema.safeParse(memo);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? INVALID_INPUT_MESSAGE };
  }

  const { db } = await import("@/db/client");
  const [updated] = await db
    .update(cases)
    .set({ memo: parsed.data || null, updatedAt: new Date() })
    .where(eq(cases.id, caseId))
    .returning({ memo: cases.memo });

  return updated ? { ok: true, memo: updated.memo } : { ok: false, message: CASE_NOT_FOUND_MESSAGE };
}

export interface UpdateCaseInput {
  name: string;
  referenceNumber?: string;
  technicalField?: string;
}

/**
 * 案件名・管理番号・技術分野を更新するServer Action。
 * 作成時（createCase）と同じバリデーション制約を再利用する（`updateCaseSchema` は
 * `createCaseSchema` からmemoを除いたもの）。フォーム送信ではなくClient Componentから
 * 直接呼び出す想定（`updateCaseMemo` と同じパターン）。
 */
export async function updateCase(caseId: string, input: UpdateCaseInput): Promise<ActionResult> {
  const parsed = updateCaseSchema.safeParse({
    name: input.name,
    referenceNumber: input.referenceNumber ?? "",
    technicalField: input.technicalField ?? "",
  });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? INVALID_INPUT_MESSAGE };
  }

  const { db } = await import("@/db/client");
  const updated = await db
    .update(cases)
    .set({
      name: parsed.data.name,
      referenceNumber: parsed.data.referenceNumber || null,
      technicalField: parsed.data.technicalField || null,
      updatedAt: new Date(),
    })
    .where(eq(cases.id, caseId))
    .returning({ id: cases.id });

  return updated.length > 0 ? { ok: true } : { ok: false, message: CASE_NOT_FOUND_MESSAGE };
}

/**
 * 案件を削除するServer Action。削除後は案件一覧へredirectする。
 *
 * `search_terms` / `search_runs` / `case_patents` は `cases.id` へのFK制約に
 * `ON DELETE CASCADE` が設定されているためDB側で自動的に削除される（`drizzle/0000_*.sql` 参照）。
 * 一方 `llm_logs.case_id` にはFK制約が存在しない（意図的にpatentId/caseIdどちらも任意の
 * ログ用カラムとして設計されている）ため、案件削除時にオーファンとして残ってしまう。
 * スキーマ変更はできない前提のため、ここでアプリケーション側から明示的に削除する。
 */
export async function deleteCase(caseId: string): Promise<void> {
  const { db } = await import("@/db/client");
  await db.delete(llmLogs).where(eq(llmLogs.caseId, caseId));
  await db.delete(cases).where(eq(cases.id, caseId));

  redirect("/cases");
}
