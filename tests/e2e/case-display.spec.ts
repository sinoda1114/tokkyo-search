import { test, expect } from "@playwright/test";
import { seedCaseAndPatent, seedLongTextAndLog } from "./seed";

const LONG_TEXT = "https://example.com/" + "verylongword".repeat(6);

test("幅の狭い画面でも、長い英単語で横にはみ出さない", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const { caseId } = await seedCaseAndPatent();
  await seedLongTextAndLog(caseId, LONG_TEXT);

  for (const path of ["/cases", `/cases/${caseId}`, `/cases/${caseId}/terms`]) {
    await page.goto(path);
    await expect(page.getByText(LONG_TEXT).first()).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBe(375);
  }
  // 見出しがボタンに押されて、1文字ずつ縦に並ばないこと。
  await page.goto(`/cases/${caseId}`);
  const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
  expect(heading!.width).toBeGreaterThan(300);
});

test("AI送受信ログは、開いたときに内容を読み込む", async ({ page }) => {
  const { caseId } = await seedCaseAndPatent();
  await seedLongTextAndLog(caseId, "案件");
  const response = await page.goto(`/cases/${caseId}`);
  expect(await response!.text()).not.toContain("AIへ送信した内容");

  // ハイドレーション前に開くと読み込みが始まらないことがあるため、表示されるまで開き直す。
  await expect(async () => {
    await page.getByText("送受信の内容").click();
    await expect(page.getByText("AIへ送信した内容")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(page.getByText("AIから受信した内容")).toBeVisible();
});
