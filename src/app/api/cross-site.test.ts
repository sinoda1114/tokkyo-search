import { expect, it, vi } from "vitest";

// 拒否より先に処理へ進むと、DBやBigQueryに触れて失敗する。
vi.mock("@/db/client", () => {
  throw new Error("拒否すべき要求がDBに届いた");
});

import { POST as postExpansions } from "./cases/[caseId]/expansions/route";
import { POST as postSearch } from "./cases/[caseId]/search/route";
import { POST as postAnalysis } from "./patents/[patentId]/analysis/route";
import { GET as getLookup } from "./patents/lookup/route";

function crossSiteRequest(method: string): Request {
  return new Request("https://app.example/api?publicationNumber=JP-2015000123-A", {
    method,
    headers: { "sec-fetch-site": "cross-site" },
  });
}

it.each([
  ["検索", () => postSearch(crossSiteRequest("POST"), { params: Promise.resolve({ caseId: "c" }) })],
  [
    "検索語の展開",
    () => postExpansions(crossSiteRequest("POST"), { params: Promise.resolve({ caseId: "c" }) }),
  ],
  [
    "AI解析",
    () => postAnalysis(crossSiteRequest("POST"), { params: Promise.resolve({ patentId: "p" }) }),
  ],
  ["公開番号の取得", () => getLookup(crossSiteRequest("GET"))],
])("%sのAPIは、別サイトからの要求を403で拒否する", async (_label, send) => {
  expect((await send()).status).toBe(403);
});
