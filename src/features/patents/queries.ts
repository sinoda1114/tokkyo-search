import { eq } from "drizzle-orm";
import { patents } from "@/db/schema";

export type Patent = typeof patents.$inferSelect;

export async function getPatentById(patentId: string): Promise<Patent | undefined> {
  const { db } = await import("@/db/client");
  const rows = await db.select().from(patents).where(eq(patents.id, patentId)).limit(1);
  return rows[0];
}
