import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db/client", async () => {
  const { createTestDb } = await import("@/db/test-utils");
  const testDb = await createTestDb();
  return { db: testDb };
});

import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clearTestDb } from "@/db/test-utils";
import { cases, casePatents, patents } from "@/db/schema";
import { ratePatent, saveEvaluationComment } from "@/features/patents/evaluation-actions";

async function seedCaseAndPatent(caseId: string, patentId: string): Promise<void> {
  await db.insert(cases).values({ id: caseId, name: "テスト案件" });
  await db.insert(patents).values({ id: patentId, publicationNumber: `JP-${patentId}-A` });
}

async function findEvaluation(caseId: string, patentId: string) {
  const rows = await db
    .select()
    .from(casePatents)
    .where(and(eq(casePatents.caseId, caseId), eq(casePatents.patentId, patentId)));
  return rows[0];
}

beforeEach(async () => {
  await clearTestDb(db);
});

describe("ratePatent", () => {
  it("statusがexcludedでexclusionReason未入力のときバリデーションエラーになりDBに保存しない", async () => {
    await seedCaseAndPatent("case-1", "patent-1");

    expect(
      await ratePatent({ caseId: "case-1", patentId: "patent-1", status: "excluded" }),
    ).toEqual({ ok: false, message: "対象外にする場合は対象外理由を入力してください" });

    const rows = await db.select().from(casePatents);
    expect(rows).toHaveLength(0);
  });

  it("statusがexcludedでexclusionReasonが空白のみのときもバリデーションエラーになる", async () => {
    await seedCaseAndPatent("case-1b", "patent-1b");

    expect(
      await ratePatent({
        caseId: "case-1b",
        patentId: "patent-1b",
        status: "excluded",
        exclusionReason: "   ",
      }),
    ).toEqual({ ok: false, message: "対象外にする場合は対象外理由を入力してください" });

    const rows = await db.select().from(casePatents);
    expect(rows).toHaveLength(0);
  });

  it("importantやreferenceではexclusionReasonなしでも保存できる", async () => {
    await seedCaseAndPatent("case-2", "patent-2");

    await ratePatent({
      caseId: "case-2",
      patentId: "patent-2",
      status: "important",
      comment: "有力な先行技術",
    });

    const evaluation = await findEvaluation("case-2", "patent-2");
    expect(evaluation?.status).toBe("important");
    expect(evaluation?.comment).toBe("有力な先行技術");
    expect(evaluation?.exclusionReason).toBeNull();
  });

  it("正常系: excludedはexclusionReasonありで保存できる", async () => {
    await seedCaseAndPatent("case-3", "patent-3");

    await ratePatent({
      caseId: "case-3",
      patentId: "patent-3",
      status: "excluded",
      exclusionReason: "技術分野が異なる",
    });

    const evaluation = await findEvaluation("case-3", "patent-3");
    expect(evaluation?.status).toBe("excluded");
    expect(evaluation?.exclusionReason).toBe("技術分野が異なる");
  });

  it("既存評価をupsertで上書き更新する", async () => {
    await seedCaseAndPatent("case-4", "patent-4");
    await ratePatent({ caseId: "case-4", patentId: "patent-4", status: "reference" });

    await ratePatent({
      caseId: "case-4",
      patentId: "patent-4",
      status: "important",
      comment: "更新後コメント",
    });

    const rows = await db
      .select()
      .from(casePatents)
      .where(and(eq(casePatents.caseId, "case-4"), eq(casePatents.patentId, "patent-4")));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("important");
    expect(rows[0].comment).toBe("更新後コメント");
  });

  it("commentを省略した評価の変更では、保存済みのコメントを残す", async () => {
    await seedCaseAndPatent("case-keep", "patent-keep");
    await ratePatent({
      caseId: "case-keep",
      patentId: "patent-keep",
      status: "reference",
      comment: "大事なコメント",
    });

    await ratePatent({ caseId: "case-keep", patentId: "patent-keep", status: "important" });

    const evaluation = await findEvaluation("case-keep", "patent-keep");
    expect(evaluation?.status).toBe("important");
    expect(evaluation?.comment).toBe("大事なコメント");
  });

  it("commentに空文字を渡すと、保存済みのコメントを消す", async () => {
    await seedCaseAndPatent("case-clear", "patent-clear");
    await ratePatent({
      caseId: "case-clear",
      patentId: "patent-clear",
      status: "important",
      comment: "消すコメント",
    });

    await ratePatent({
      caseId: "case-clear",
      patentId: "patent-clear",
      status: "important",
      comment: "",
    });

    const evaluation = await findEvaluation("case-clear", "patent-clear");
    expect(evaluation?.comment).toBeNull();
  });

  it("excludedからimportantへ変更した場合exclusionReasonがクリアされる", async () => {
    await seedCaseAndPatent("case-5", "patent-5");
    await ratePatent({
      caseId: "case-5",
      patentId: "patent-5",
      status: "excluded",
      exclusionReason: "分野違い",
    });

    await ratePatent({ caseId: "case-5", patentId: "patent-5", status: "important" });

    const evaluation = await findEvaluation("case-5", "patent-5");
    expect(evaluation?.exclusionReason).toBeNull();
    expect(evaluation?.status).toBe("important");
  });

  it("unratedへの評価解除も保存できる", async () => {
    await seedCaseAndPatent("case-6", "patent-6");
    await ratePatent({ caseId: "case-6", patentId: "patent-6", status: "important" });

    await ratePatent({ caseId: "case-6", patentId: "patent-6", status: "unrated" });

    const evaluation = await findEvaluation("case-6", "patent-6");
    expect(evaluation?.status).toBe("unrated");
  });

  it("caseIdが空文字のときバリデーションエラーになる", async () => {
    expect(
      await ratePatent({ caseId: "", patentId: "patent-7", status: "reference" }),
    ).toEqual({ ok: false, message: "caseIdは必須です" });
  });

  it("commentが2001文字のときバリデーションエラーになる", async () => {
    await seedCaseAndPatent("case-8", "patent-8");

    expect(
      await ratePatent({
        caseId: "case-8",
        patentId: "patent-8",
        status: "reference",
        comment: "あ".repeat(2001),
      }),
    ).toEqual({ ok: false, message: "コメントは2000文字以内で入力してください" });
  });
});

describe("saveEvaluationComment", () => {
  it("保存済みの評価と対象外理由を変えずに、コメントだけを保存する", async () => {
    await seedCaseAndPatent("case-c1", "patent-c1");
    await ratePatent({
      caseId: "case-c1",
      patentId: "patent-c1",
      status: "excluded",
      exclusionReason: "分野違い",
    });

    const result = await saveEvaluationComment({
      caseId: "case-c1",
      patentId: "patent-c1",
      comment: "後から足したコメント",
    });

    expect(result).toEqual({ ok: true });
    expect(await findEvaluation("case-c1", "patent-c1")).toMatchObject({
      status: "excluded",
      exclusionReason: "分野違い",
      comment: "後から足したコメント",
    });
  });

  it("未評価の特許では、未評価のままコメントを保存する", async () => {
    await seedCaseAndPatent("case-c2", "patent-c2");

    await saveEvaluationComment({ caseId: "case-c2", patentId: "patent-c2", comment: "気になる" });

    expect(await findEvaluation("case-c2", "patent-c2")).toMatchObject({
      status: "unrated",
      comment: "気になる",
    });
  });

  it("空文字を渡すとコメントを消す", async () => {
    await seedCaseAndPatent("case-c3", "patent-c3");
    await saveEvaluationComment({ caseId: "case-c3", patentId: "patent-c3", comment: "消す" });

    await saveEvaluationComment({ caseId: "case-c3", patentId: "patent-c3", comment: "" });

    expect((await findEvaluation("case-c3", "patent-c3"))?.comment).toBeNull();
  });

  it("2001文字のコメントは保存せず、理由を返す", async () => {
    await seedCaseAndPatent("case-c4", "patent-c4");

    expect(
      await saveEvaluationComment({
        caseId: "case-c4",
        patentId: "patent-c4",
        comment: "あ".repeat(2001),
      }),
    ).toEqual({ ok: false, message: "コメントは2000文字以内で入力してください" });
    expect(await findEvaluation("case-c4", "patent-c4")).toBeUndefined();
  });
});

it("評価とコメントの保存で、案件の更新日時が進む", async () => {
  const old = new Date("2020-01-01T00:00:00Z");
  await seedCaseAndPatent("case-u", "patent-u");
  const readUpdatedAt = async () => (await db.select().from(cases))[0].updatedAt.getTime();

  await db.update(cases).set({ updatedAt: old });
  await ratePatent({ caseId: "case-u", patentId: "patent-u", status: "important" });
  expect(await readUpdatedAt()).toBeGreaterThan(old.getTime());

  await db.update(cases).set({ updatedAt: old });
  await saveEvaluationComment({ caseId: "case-u", patentId: "patent-u", comment: "メモ" });
  expect(await readUpdatedAt()).toBeGreaterThan(old.getTime());
});
