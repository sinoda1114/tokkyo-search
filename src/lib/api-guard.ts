import { NextResponse } from "next/server";
import { RateLimitExceededError, checkRateLimit, type RateLimitOptions } from "./rate-limit";
import { getRequestIp } from "./request-ip";

function isCrossSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    return site !== "same-origin" && site !== "none";
  }
  const origin = request.headers.get("origin");
  if (!origin) {
    return false;
  }
  return !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host");
}

/**
 * 別のサイトのページから送られた要求なら403を返し、そうでなければnullを返す。
 * Basic認証の情報はブラウザが自動で付けるため、これがないと、別サイトを開いただけで
 * 課金を伴う処理を実行される（CSRF）。
 */
export function rejectCrossSite(request: Request): Response | null {
  return isCrossSite(request)
    ? NextResponse.json({ error: "この画面からは実行できません" }, { status: 403 })
    : null;
}

/**
 * 同じIPからの回数が上限を超えていれば429を返し、そうでなければ1回と数えてnullを返す。
 * `scope` ごとに別々に数える。入力エラーを数えないよう、課金を伴う処理の直前に呼ぶ。
 */
export function rejectTooManyRequests(
  request: Request,
  scope: string,
  options: RateLimitOptions,
): Response | null {
  try {
    checkRateLimit(`${scope}:${getRequestIp(request)}`, options);
    return null;
  } catch (error: unknown) {
    if (error instanceof RateLimitExceededError) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    throw error;
  }
}
