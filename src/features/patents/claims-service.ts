import { eq } from "drizzle-orm";
import { env } from "@/lib/env";
import { patents } from "@/db/schema";
import { runSearchQuery } from "@/lib/bigquery/client";
import { buildClaimsLookupQuery } from "@/features/patent-search/query-builder";

interface ClaimsLookupRow {
  claims_ja: string | null;
}

export async function fetchAndCacheClaims(patentId: string): Promise<string | null> {
  const { db } = await import("@/db/client");

  const rows = await db.select().from(patents).where(eq(patents.id, patentId)).limit(1);
  const patent = rows[0];
  if (!patent) {
    return null;
  }
  if (patent.claimsText) {
    return patent.claimsText;
  }

  const query = buildClaimsLookupQuery(env.GCP_PROJECT_ID, env.BQ_DATASET, patent.publicationNumber);
  const result = await runSearchQuery<ClaimsLookupRow>(query);
  const claimsText = result.rows[0]?.claims_ja ?? null;
  if (!claimsText) {
    return null;
  }

  await db.update(patents).set({ claimsText }).where(eq(patents.id, patentId));
  return claimsText;
}
