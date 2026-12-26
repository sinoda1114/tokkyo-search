import { expect, test } from "@playwright/test";
import { seedCaseAndPatent, seedOriginalTerms } from "./seed";

test("検索語が上限の50件を超える案件でも、選択を変えずにAI展開できる", async ({ page }) => {
  const { caseId } = await seedCaseAndPatent();
  await seedOriginalTerms(
    caseId,
    Array.from({ length: 51 }, (_, index) => `検索語${index + 1}`),
  );
  await page.goto(`/cases/${caseId}/terms`);

  const section = page.locator("section", {
    has: page.getByRole("heading", { level: 2, name: "AIによる検索語展開" }),
  });
  const run = section.getByRole("button", { name: "AI展開を実行" });
  await expect(section.getByText("51件中50件を選択中")).toBeVisible();

  await expect(async () => {
    await section.locator("label.checkbox__content:not([data-selected])").click({ timeout: 1_000 });
    await expect(section.getByText("選択を減らしてください。")).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await expect(run).toBeDisabled();

  await section.locator("label.checkbox__content").first().click();
  await run.click();
  await expect(section.getByRole("button", { name: "選択した候補を保存" })).toBeVisible();
});
