import { describe, expect, it, afterEach } from "vitest";
import { NextRequest } from "next/server";
import proxy from "./proxy";

const ORIGINAL_USER = process.env.BASIC_AUTH_USER;
const ORIGINAL_PASSWORD = process.env.BASIC_AUTH_PASSWORD;

function buildRequest(headers?: Record<string, string>): NextRequest {
  return new NextRequest("http://localhost/cases", { headers });
}

function basicAuthHeader(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
}

afterEach(() => {
  if (ORIGINAL_USER === undefined) {
    delete process.env.BASIC_AUTH_USER;
  } else {
    process.env.BASIC_AUTH_USER = ORIGINAL_USER;
  }
  if (ORIGINAL_PASSWORD === undefined) {
    delete process.env.BASIC_AUTH_PASSWORD;
  } else {
    process.env.BASIC_AUTH_PASSWORD = ORIGINAL_PASSWORD;
  }
});

describe("proxy (Basic Auth gate)", () => {
  it("BASIC_AUTH_USER/PASSWORD未設定のとき認証をスキップする", () => {
    delete process.env.BASIC_AUTH_USER;
    delete process.env.BASIC_AUTH_PASSWORD;

    const response = proxy(buildRequest());

    expect(response.status).toBe(200);
  });

  it("Authorizationヘッダがないとき401を返す", () => {
    process.env.BASIC_AUTH_USER = "admin";
    process.env.BASIC_AUTH_PASSWORD = "secret";

    const response = proxy(buildRequest());

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain("Basic");
  });

  it.each([
    ["パスワード", "admin", "wrong"],
    ["ユーザー名", "wrong", "secret"],
  ])("%sが誤っているとき401を返す", (_label, user, password) => {
    process.env.BASIC_AUTH_USER = "admin";
    process.env.BASIC_AUTH_PASSWORD = "secret";

    const response = proxy(
      buildRequest({ authorization: basicAuthHeader(user, password) }),
    );

    expect(response.status).toBe(401);
  });

  it("正しいユーザー名/パスワードのとき通過させる", () => {
    process.env.BASIC_AUTH_USER = "admin";
    process.env.BASIC_AUTH_PASSWORD = "secret";

    const response = proxy(
      buildRequest({ authorization: basicAuthHeader("admin", "secret") }),
    );

    expect(response.status).toBe(200);
  });

  it("パスワードに:を含む場合も正しく検証する", () => {
    process.env.BASIC_AUTH_USER = "admin";
    process.env.BASIC_AUTH_PASSWORD = "sec:ret";

    const response = proxy(
      buildRequest({ authorization: basicAuthHeader("admin", "sec:ret") }),
    );

    expect(response.status).toBe(200);
  });

  it.each([
    ["admin", undefined],
    [undefined, "secret"],
  ])("ユーザー名とパスワードの片方だけが設定されているとき、公開せずに503を返す", (user, password) => {
    delete process.env.BASIC_AUTH_USER;
    delete process.env.BASIC_AUTH_PASSWORD;
    if (user) process.env.BASIC_AUTH_USER = user;
    if (password) process.env.BASIC_AUTH_PASSWORD = password;

    expect(proxy(buildRequest()).status).toBe(503);
  });

  it("日本語のパスワードと、小文字の basic を受け付ける", () => {
    process.env.BASIC_AUTH_USER = "admin";
    process.env.BASIC_AUTH_PASSWORD = "秘密:の言葉";
    const header = basicAuthHeader("admin", "秘密:の言葉").replace("Basic", "basic");

    expect(proxy(buildRequest({ authorization: header })).status).toBe(200);
  });

  it.each(["Basic !!!", "Basic /w==", `Basic ${btoa("no-separator")}`, "Bearer token"])(
    "読み取れない認証情報 %s では401を返す",
    (authorization) => {
      process.env.BASIC_AUTH_USER = "admin";
      process.env.BASIC_AUTH_PASSWORD = "secret";

      expect(proxy(buildRequest({ authorization })).status).toBe(401);
    },
  );
});
