import { test, expect, type Page } from "@playwright/test";
import { seedCaseAndPatent } from "./seed";

async function saveComment(page: Page, comment: string): Promise<void> {
  await page.getByLabel("評価コメント").fill(comment);
  await page.getByRole("button", { name: "コメントを保存" }).click();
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
