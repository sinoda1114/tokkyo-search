import { beforeEach, expect, it, vi } from "vitest";

const { fetchAndCacheClaimsMock } = vi.hoisted(() => ({ fetchAndCacheClaimsMock: vi.fn() }));
vi.mock("./claims-service", () => ({ fetchAndCacheClaims: fetchAndCacheClaimsMock }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.1" }),
}));

import { resetRateLimitStoreForTests } from "@/lib/rate-limit";
import { loadClaims } from "./actions";

beforeEach(() => {
  resetRateLimitStoreForTests();
  fetchAndCacheClaimsMock.mockReset().mockResolvedValue(null);
});

it("短時間に11回目を取得しようとすると、BigQueryを呼ばずに理由を返す", async () => {
  for (let i = 0; i < 10; i += 1) {
    expect(await loadClaims("patent-1")).toEqual({ ok: true, claimsText: null });
  }

  expect(await loadClaims("patent-1")).toMatchObject({
    ok: false,
    message: expect.stringContaining("リクエストが多すぎます"),
  });
  expect(fetchAndCacheClaimsMock).toHaveBeenCalledTimes(10);
});

it("取得した請求項を返す", async () => {
  fetchAndCacheClaimsMock.mockResolvedValue("請求項1");

  expect(await loadClaims("patent-1")).toEqual({ ok: true, claimsText: "請求項1" });
  expect(fetchAndCacheClaimsMock).toHaveBeenCalledWith("patent-1");
});
