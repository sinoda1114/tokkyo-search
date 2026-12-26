import { test, expect, type Page } from "@playwright/test";
import { seedCaseAndPatent } from "./seed";

/** Server Action の通信だけを失敗させる。 */
async function failServerActions(page: Page): Promise<void> {
  await page.route("**/*", (route) =>
    route.request().headers()["next-action"] ? route.abort() : route.fallback(),
  );
}

/** ハイドレーション前の入力は一部しか反映されないことがあるため、反映されるまで入力し直す。 */
async function fillTerms(page: Page, value: string): Promise<void> {
  const input = page.getByLabel("検索語（カンマ・読点・改行区切りで複数入力可）");
  await expect(async () => {
    await input.fill(value);
    await page.getByRole("button", { name: "検索語を登録" }).click();
    await expect(page.getByRole("status").or(page.getByRole("alert")).first()).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
}

test("検索語の登録に失敗しても、入力が残り、その場に理由が出る", async ({ page }) => {
  const { caseId } = await seedCaseAndPatent();
  await page.goto(`/cases/${caseId}/terms`);
  await failServerActions(page);

  await fillTerms(page, "放熱構造");

  await expect(
    page.getByText("検索語の登録に失敗しました。もう一度お試しください。"),
  ).toBeVisible();
  await expect(page.getByLabel("検索語（カンマ・読点・改行区切りで複数入力可）")).toHaveValue(
    "放熱構造",
  );
});

test("長すぎる検索語は理由を伝えて入力欄に残し、残りは登録する", async ({ page }) => {
  const { caseId } = await seedCaseAndPatent();
  await page.goto(`/cases/${caseId}/terms`);
  const tooLong = "長".repeat(101);

  await fillTerms(page, `銅，${tooLong}`);

  await expect(page.getByText(/1件は100文字を超えるため、登録していません。/)).toBeVisible();
  await expect(page.getByLabel("検索語（カンマ・読点・改行区切りで複数入力可）")).toHaveValue(
    tooLong,
  );
  await expect(page.getByRole("button", { name: "銅を削除" })).toBeVisible();
});

test("解析結果の語を、既存の検索語と同じグループに追加できる", async ({ page }) => {
  const { caseId, patentId } = await seedCaseAndPatent();
  await page.goto(`/cases/${caseId}/terms`);
  await fillTerms(page, "放熱");
  await expect(page.getByRole("button", { name: "放熱を削除" })).toBeVisible();
  await page.goto(`/cases/${caseId}/patents/${patentId}`);
  await expect(async () => {
    await page.getByRole("button", { name: /AI解析を実行|再実行/ }).click();
    await expect(page.getByRole("heading", { name: "解析結果から検索語を追加" })).toBeVisible({
      timeout: 5000,
    });
  }).toPass();
  // 見た目の装飾がチェックボックスの入力欄を覆うため、ラベルを押す。
  await page.getByRole("group", { name: "再検索候補語" }).getByText("放熱機構").click();

  await page.getByRole("button", { name: "選択した語を検索語に追加" }).click();
  await expect(page.getByText("追加先を選択してください。")).toBeVisible();

  await page.getByRole("button", { name: /追加先/ }).click();
  await page.getByRole("option", { name: "「放熱」のグループ" }).click();
  await page.getByRole("button", { name: "選択した語を検索語に追加" }).click();
  await expect(page.getByText("1件の検索語を登録しました。")).toBeVisible();

  await page.goto(`/cases/${caseId}/terms`);
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(["放熱"]);
  await expect(page.getByText("[類義語] 放熱機構")).toBeVisible();
});

test("存在しない案件では、日本語で案内する", async ({ page }) => {
  await page.goto("/cases/no-such-case");

  await expect(page.getByRole("heading", { name: "ページが見つかりません" })).toBeVisible();
  await expect(page.getByRole("link", { name: "案件一覧へ戻る" })).toBeVisible();
});
