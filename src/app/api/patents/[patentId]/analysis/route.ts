import { NextResponse } from "next/server";
import { getPatentById } from "@/features/patents/queries";
import { getOrRunAnalysis } from "@/features/analysis/analysis-service";
import { rejectCrossSite, rejectTooManyRequests } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

// force=trueで再実行するとGemini呼び出しが発生するため、同一IPからの連打を抑制する。
const ANALYSIS_RATE_LIMIT = { limit: 10, windowMs: 60_000 };

interface RouteContext {
  params: Promise<{ patentId: string }>;
}

interface ForceRequestBody {
  force?: unknown;
}

function isForceRequestBody(value: unknown): value is ForceRequestBody {
  return typeof value === "object" && value !== null;
}

async function resolveForce(request: Request): Promise<boolean> {
  const url = new URL(request.url);
  if (url.searchParams.get("force") === "true") {
    return true;
  }

  const text = await request.text();
  if (!text) {
    return false;
  }

  try {
    const body: unknown = JSON.parse(text);
    return isForceRequestBody(body) ? Boolean(body.force) : false;
  } catch {
    return false;
  }
}

/** この ID を渡さないと、案件詳細の AI 送受信ログに解析が出ない。 */
function resolveCaseId(request: Request): string | undefined {
  const url = new URL(request.url);
  const caseId = url.searchParams.get("caseId");
  return caseId && caseId.trim() !== "" ? caseId : undefined;
}

export async function POST(request: Request, { params }: RouteContext): Promise<Response> {
  const crossSite = rejectCrossSite(request);
  if (crossSite) {
    return crossSite;
  }

  const { patentId } = await params;

  const patent = await getPatentById(patentId);
  if (!patent) {
    return NextResponse.json({ error: "特許が見つかりません" }, { status: 404 });
  }

  const tooMany = rejectTooManyRequests(request, "analysis", ANALYSIS_RATE_LIMIT);
  if (tooMany) {
    return tooMany;
  }

  const force = await resolveForce(request);
  const caseId = resolveCaseId(request);
  const result = await getOrRunAnalysis(patentId, force, caseId);
  return NextResponse.json(result);
}
