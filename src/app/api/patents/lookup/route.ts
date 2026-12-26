import { NextResponse } from "next/server";
import { lookupPatentByPublicationNumber } from "@/features/patents/patent-lookup-service";
import { rejectCrossSite, rejectTooManyRequests } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

// BigQueryはクエリごとに課金が発生しうるため、同一IPからの連打を抑制する。
const LOOKUP_RATE_LIMIT = { limit: 10, windowMs: 60_000 };

const MISSING_PARAM_MESSAGE = "publicationNumberは必須です";
const NOT_FOUND_MESSAGE = "特許情報を取得できませんでした";
const LOOKUP_ERROR_MESSAGE = "特許情報を取得できませんでした";

export async function GET(request: Request): Promise<Response> {
  const crossSite = rejectCrossSite(request);
  if (crossSite) {
    return crossSite;
  }

  const url = new URL(request.url);
  const publicationNumber = url.searchParams.get("publicationNumber")?.trim();
  if (!publicationNumber) {
    return NextResponse.json({ error: MISSING_PARAM_MESSAGE }, { status: 400 });
  }

  const tooMany = rejectTooManyRequests(request, "lookup", LOOKUP_RATE_LIMIT);
  if (tooMany) {
    return tooMany;
  }

  try {
    const result = await lookupPatentByPublicationNumber(publicationNumber);
    if (!result) {
      return NextResponse.json({ error: NOT_FOUND_MESSAGE }, { status: 404 });
    }
    return NextResponse.json({ patentId: result.patentId });
  } catch {
    return NextResponse.json({ error: LOOKUP_ERROR_MESSAGE }, { status: 500 });
  }
}
