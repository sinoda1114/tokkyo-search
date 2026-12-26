import { test, expect, type Page } from "@playwright/test";
import { seedCaseAndPatent } from "./seed";

async function saveComment(page: Page, comment: string): Promise<void> {
  const input = page.getByLabel("評価コメント");
  const saveButton = page.getByRole("button", { name: "コメントを保存" });
  // ハイドレーション前の入力は一部しか反映されないことがあるため、反映されるまで入力し直す。
  await expect(async () => {
    await input.fill(comment);
    await expect(input).toHaveValue(comment, { timeout: 500 });
    await expect(saveButton).toBeEnabled({ timeout: 500 });
  }).toPass();
  await saveButton.click();
  await expect(page.getByText("変更がありません")).toBeVisible();
}

test("古い検索結果の画面で評価しても、別の画面で保存したコメントが残る", async ({ page, context }) => {
  const { caseId, patentId, runId } = await seedCaseAndPatent();
  const detailUrl = `/cases/${caseId}/patents/${patentId}`;
  await page.goto(`/cases/${caseId}/runs/${runId}`);
  await expect(page.getByText("評価: 未評価")).toBeVisible();

  const detailPage = await context.newPage();
  await detailPage.goto(detailUrl);
  await saveComment(detailPage, "大事なコメント");

  await page.getByRole("button", { name: "重要" }).click();
  await expect(page.getByText("評価: 重要")).toBeVisible();

  await detailPage.goto(detailUrl);
  await expect(detailPage.getByText("評価: 重要")).toBeVisible();
  await expect(detailPage.getByLabel("評価コメント")).toHaveValue("大事なコメント");
});

test("保存済みの評価コメントを空にして保存できる", async ({ page }) => {
  const { caseId, patentId } = await seedCaseAndPatent();
  const detailUrl = `/cases/${caseId}/patents/${patentId}`;
  await page.goto(detailUrl);
  await saveComment(page, "消すコメント");
  await page.reload();
  await expect(page.getByLabel("評価コメント")).toHaveValue("消すコメント");

  await saveComment(page, "");

  await page.reload();
  await expect(page.getByLabel("評価コメント")).toHaveValue("");
});

test("古い詳細画面でコメントを保存しても、別の画面で付けた評価と理由が残る", async ({ page, context }) => {
  const { caseId, patentId, runId } = await seedCaseAndPatent();
  const detailUrl = `/cases/${caseId}/patents/${patentId}`;
  const stalePage = await context.newPage();
  await stalePage.goto(detailUrl);
  await expect(stalePage.getByText("評価: 未評価")).toBeVisible();

  await page.goto(`/cases/${caseId}/runs/${runId}`);
  await expect(async () => {
    await page.getByRole("button", { name: "対象外" }).click();
    await expect(page.getByLabel("対象外理由")).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.getByLabel("対象外理由").fill("分野が違う");
  await page.getByRole("button", { name: "対象外として保存" }).click();
  await expect(page.getByText("評価: 対象外")).toBeVisible();

  await saveComment(stalePage, "後から足したコメント");

  await page.goto(detailUrl);
  await expect(page.getByText("評価: 対象外")).toBeVisible();
  await expect(page.getByLabel("評価コメント")).toHaveValue("後から足したコメント");
  await page.goto(`/cases/${caseId}`);
  await expect(page.getByText("対象外理由: 分野が違う")).toBeVisible();
});

test("対象外の理由を書きかけてキャンセルすると、書きかけの内容は残らない", async ({ page }) => {
  const { caseId, patentId } = await seedCaseAndPatent();
  await page.goto(`/cases/${caseId}/patents/${patentId}`);
  const openReason = () =>
    expect(async () => {
      await page.getByRole("button", { name: "対象外" }).click();
      await expect(page.getByLabel("対象外理由")).toBeVisible({ timeout: 500 });
    }).toPass();
  await openReason();
  await page.getByLabel("対象外理由").fill("書きかけ");

  await page.getByRole("button", { name: "キャンセル" }).click();

  await openReason();
  await expect(page.getByLabel("対象外理由")).toHaveValue("");
});
