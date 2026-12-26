"use server";

import { headers } from "next/headers";
import type { ActionResult } from "@/lib/action-result";
import { RateLimitExceededError, checkRateLimit } from "@/lib/rate-limit";
import { getRequestIp } from "@/lib/request-ip";
import { fetchAndCacheClaims } from "./claims-service";

// 請求項が見つからない特許では毎回BigQueryを呼ぶため、同一IPからの連打を抑制する。
const CLAIMS_RATE_LIMIT = { limit: 10, windowMs: 60_000 };

export async function loadClaims(
  patentId: string,
): Promise<ActionResult<{ claimsText: string | null }>> {
  try {
    checkRateLimit(`claims:${getRequestIp({ headers: await headers() })}`, CLAIMS_RATE_LIMIT);
  } catch (error: unknown) {
    if (error instanceof RateLimitExceededError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
  return { ok: true, claimsText: await fetchAndCacheClaims(patentId) };
}
