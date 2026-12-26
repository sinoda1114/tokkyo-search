import { test, expect } from "@playwright/test";
import { seedCaseAndPatent } from "./seed";

test("AI解析の再実行に失敗しても、表示中の解析結果を残してエラーを知らせる", async ({ page }) => {
  const { caseId, patentId } = await seedCaseAndPatent();
  await page.goto(`/cases/${caseId}/patents/${patentId}`);

  await page.getByRole("button", { name: "AI解析を実行" }).click();
  const overview = page.getByText("（E2Eテスト用フィクスチャ）", { exact: false }).first();
  await expect(overview).toBeVisible();

  await page.route("**/api/patents/*/analysis?*", (route) =>
    route.fulfill({ json: { status: "error", errorMessage: "接続に失敗しました" } }),
  );
  await page.getByRole("button", { name: "再実行" }).click();

  await expect(page.getByText("接続に失敗しました")).toBeVisible();
  await expect(overview).toBeVisible();
});
