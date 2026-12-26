"use server";

import { z } from "zod";
import { eq, sql } from "drizzle-orm";
import { casePatents, cases, casePatentStatusValues, type CasePatentStatus } from "@/db/schema";
import type { ActionResult } from "@/lib/action-result";

const INVALID_INPUT_MESSAGE = "入力内容が正しくありません。";

const caseIdSchema = z.string().trim().min(1, "caseIdは必須です");
const patentIdSchema = z.string().trim().min(1, "patentIdは必須です");
const commentSchema = z.string().trim().max(2000, "コメントは2000文字以内で入力してください");

const ratePatentSchema = z
  .object({
    caseId: caseIdSchema,
    patentId: patentIdSchema,
    status: z.enum(casePatentStatusValues),
    comment: commentSchema.optional(),
    exclusionReason: z.string().trim().max(500, "対象外理由は500文字以内で入力してください").optional(),
  })
  .refine((data) => data.status !== "excluded" || (data.exclusionReason ?? "").length > 0, {
    message: "対象外にする場合は対象外理由を入力してください",
    path: ["exclusionReason"],
  });

export interface RatePatentInput {
  caseId: string;
  patentId: string;
  status: CasePatentStatus;
  /** 省略すると保存済みのコメントを変更しない。空文字を渡すと消す。 */
  comment?: string;
  exclusionReason?: string;
}

/**
 * 特許の評価（重要/参考/対象外/未評価）を保存するServer Action。
 * PK(caseId, patentId)に対するupsertのため、初回評価も既存評価の更新も同じ関数で扱う。
 * status: "excluded" のときexclusionReasonは必須（Zodのrefineでバリデーションし、
 * 違反時は理由を戻り値で返す）。excluded以外に変更した場合、exclusionReasonは保存しない
 * （既存の対象外理由を引きずらないようクリアする）。
 */
export async function ratePatent(input: RatePatentInput): Promise<ActionResult> {
  const result = ratePatentSchema.safeParse(input);
  if (!result.success) {
    return { ok: false, message: result.error.issues[0]?.message ?? INVALID_INPUT_MESSAGE };
  }
  const parsed = result.data;

  const comment = parsed.comment || null;
  const exclusionReason = parsed.status === "excluded" ? (parsed.exclusionReason ?? null) : null;

  const { db } = await import("@/db/client");
  await db.batch([
    db
      .insert(casePatents)
      .values({
        caseId: parsed.caseId,
        patentId: parsed.patentId,
        status: parsed.status,
        comment,
        exclusionReason,
      })
      .onConflictDoUpdate({
        target: [casePatents.caseId, casePatents.patentId],
        set: {
          status: sql`excluded.status`,
          ...(parsed.comment === undefined ? {} : { comment: sql`excluded.comment` }),
          exclusionReason: sql`excluded.exclusion_reason`,
          updatedAt: new Date(),
        },
      }),
    // 案件一覧は更新日時の新しい順に上限まで表示するため、評価も更新として扱う。
    db.update(cases).set({ updatedAt: new Date() }).where(eq(cases.id, parsed.caseId)),
  ]);

  return { ok: true };
}

const saveCommentSchema = z.object({
  caseId: caseIdSchema,
  patentId: patentIdSchema,
  comment: commentSchema,
});

export interface SaveEvaluationCommentInput {
  caseId: string;
  patentId: string;
  /** 空文字を渡すと、保存済みのコメントを消す。 */
  comment: string;
}

/**
 * 評価コメントだけを保存するServer Action。
 * 別の画面で変わった評価と対象外理由を古い値に戻さないよう、どちらも受け取らず、書き換えない。
 */
export async function saveEvaluationComment(
  input: SaveEvaluationCommentInput,
): Promise<ActionResult> {
  const result = saveCommentSchema.safeParse(input);
  if (!result.success) {
    return { ok: false, message: result.error.issues[0]?.message ?? INVALID_INPUT_MESSAGE };
  }
  const { caseId, patentId } = result.data;
  const comment = result.data.comment || null;

  const { db } = await import("@/db/client");
  await db.batch([
    db
      .insert(casePatents)
      .values({ caseId, patentId, comment })
      .onConflictDoUpdate({
        target: [casePatents.caseId, casePatents.patentId],
        set: { comment, updatedAt: new Date() },
      }),
    db.update(cases).set({ updatedAt: new Date() }).where(eq(cases.id, caseId)),
  ]);

  return { ok: true };
}
