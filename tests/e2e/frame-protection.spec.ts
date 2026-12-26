import { test, expect } from "@playwright/test";

test("別サイトの枠の中に表示させないヘッダーを返す", async ({ request }) => {
  const headers = (await request.get("/cases")).headers();

  expect(headers["content-security-policy"]).toBe("frame-ancestors 'none'");
  expect(headers["x-frame-options"]).toBe("DENY");
});
