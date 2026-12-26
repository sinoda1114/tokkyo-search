import { beforeEach, describe, expect, it } from "vitest";
import { rejectCrossSite, rejectTooManyRequests } from "./api-guard";
import { resetRateLimitStoreForTests } from "./rate-limit";

function buildRequest(headers: Record<string, string>): Request {
  return new Request("https://app.example/api", { method: "POST", headers });
}

beforeEach(() => {
  resetRateLimitStoreForTests();
});

describe("rejectCrossSite", () => {
  it.each([
    ["別サイトからの要求", { "sec-fetch-site": "cross-site" }],
    ["同じ親ドメインの別サイトからの要求", { "sec-fetch-site": "same-site" }],
    ["送信元のホストが違う要求", { origin: "https://evil.example", host: "app.example" }],
    ["送信元を隠した要求", { origin: "null", host: "app.example" }],
  ])("%sを403で拒否する", (_label, headers) => {
    expect(rejectCrossSite(buildRequest(headers))?.status).toBe(403);
  });

  it.each([
    ["アプリの画面からの要求", { "sec-fetch-site": "same-origin" }],
    ["URLを直接開いた要求", { "sec-fetch-site": "none" }],
    ["送信元のホストが同じ要求", { origin: "https://app.example", host: "app.example" }],
    ["ブラウザ以外からの要求", {}],
  ])("%sを通す", (_label, headers) => {
    expect(rejectCrossSite(buildRequest(headers as Record<string, string>))).toBeNull();
  });
});

describe("rejectTooManyRequests", () => {
  it("APIごとに別々に数える", () => {
    const request = buildRequest({ "x-forwarded-for": "203.0.113.1" });
    const options = { limit: 1, windowMs: 60_000 };

    expect(rejectTooManyRequests(request, "lookup", options)).toBeNull();
    expect(rejectTooManyRequests(request, "lookup", options)?.status).toBe(429);
    expect(rejectTooManyRequests(request, "search", options)).toBeNull();
  });
});
