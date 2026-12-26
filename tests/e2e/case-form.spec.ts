import { test, expect } from "@playwright/test";

const invalidInputs = [
  { label: "案件名", invalid: "   ", error: "案件名を入力してください", fixed: "直した案件名" },
  {
    label: "管理番号",
    invalid: "1".repeat(101),
    error: "管理番号は100文字以内で入力してください",
    fixed: "2026-001",
  },
  {
    label: "技術分野",
    invalid: "あ".repeat(101),
    error: "技術分野は100文字以内で入力してください",
    fixed: "画像処理",
  },
  {
    label: "メモ",
    invalid: "あ".repeat(5001),
    error: "メモは5000文字以内で入力してください",
    fixed: "直したメモ",
  },
];

for (const { label, invalid, error, fixed } of invalidInputs) {
  test(`新規案件の${label}で入力エラーになっても、直せば作成できる`, async ({ page }) => {
    await page.goto("/cases/new");
    await page.getByLabel("案件名").fill("E2Eテスト案件");
    await page.getByLabel(label).fill(invalid);
    await page.getByRole("button", { name: "案件を作成" }).click();
    await expect(page.getByText(error)).toBeVisible();
    await expect(page.getByLabel(label)).toBeFocused();
    await expect(page.getByLabel(label)).toHaveValue(invalid);

    await page.getByLabel(label).fill(fixed);
    await page.getByRole("button", { name: "案件を作成" }).click();

    await page.waitForURL((url) => /^\/cases\/(?!new$)[^/]+$/.test(url.pathname), { timeout: 10_000 });
    await expect(page.getByText(fixed).first()).toBeVisible();
  });
}

test("案件名が空のまま送信すると、案件を作成せずにエラーを表示する", async ({ page }) => {
  await page.goto("/cases/new");
  await page.getByRole("button", { name: "案件を作成" }).click();
  await expect(page.getByText("案件名を入力してください")).toBeVisible();
  await expect(page.getByLabel("案件名")).toBeFocused();
  await expect(page).toHaveURL(/\/cases\/new$/);
});
