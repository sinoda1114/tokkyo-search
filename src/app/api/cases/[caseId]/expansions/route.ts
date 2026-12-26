import { NextResponse } from "next/server";
import { z } from "zod";
import { getCaseById } from "@/features/cases/queries";
import { TERM_TEXT_MAX_LENGTH } from "@/features/search-terms/limits";
import { generateExpansion } from "@/lib/gemini/client";
import { GeminiRequestError, GeminiValidationError } from "@/lib/gemini/errors";
import { rejectCrossSite, rejectTooManyRequests } from "@/lib/api-guard";

// Gemini呼び出しを伴うため常に動的に実行する（ビルド時の静的評価・キャッシュ対象にしない）。
export const dynamic = "force-dynamic";

// Gemini呼び出しごとに課金が発生するため、同一IPからの連打を抑制する。
const EXPANSIONS_RATE_LIMIT = { limit: 10, windowMs: 60_000 };

/** 送る文字数に応じて課金されるため、1回に送る検索語の件数を抑える。 */
const MAX_TERMS = 50;

const requestBodySchema = z.object({
  terms: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(TERM_TEXT_MAX_LENGTH, `検索語は${TERM_TEXT_MAX_LENGTH}文字以内で指定してください`),
    )
    .min(1, "検索語を1件以上指定してください")
    .max(MAX_TERMS, `一度に展開できる検索語は${MAX_TERMS}件までです`),
});

interface RouteContext {
  params: Promise<{ caseId: string }>;
}

/**
 * 案件に紐づく検索語をGeminiへ送り、類義語・上位/下位概念等の展開候補を返す。
 * 実際のDB保存は行わない（UIがユーザーの選択を受けて `saveSelectedExpansions` を呼ぶ2段階UI）。
 */
export async function POST(request: Request, { params }: RouteContext): Promise<Response> {
  const crossSite = rejectCrossSite(request);
  if (crossSite) {
    return crossSite;
  }

  const { caseId } = await params;

  const caseItem = await getCaseById(caseId);
  if (!caseItem) {
    return NextResponse.json({ error: "案件が見つかりません" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "リクエストボディが不正です" }, { status: 400 });
  }

  const parsed = requestBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "検索語を1件以上指定してください" },
      { status: 400 },
    );
  }

  const tooMany = rejectTooManyRequests(request, "expansions", EXPANSIONS_RATE_LIMIT);
  if (tooMany) {
    return tooMany;
  }

  try {
    const result = await generateExpansion(
      parsed.data.terms,
      caseItem.technicalField ?? undefined,
      caseId,
    );
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof GeminiRequestError || error instanceof GeminiValidationError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    return NextResponse.json({ error: "検索語展開に失敗しました" }, { status: 500 });
  }
}
