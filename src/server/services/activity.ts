import { activity } from "@/server/db/schema";
import type { Executor } from "@/server/db";

export async function logActivity(
  ex: Executor,
  entry: { actorId: string | null; action: string; entityType: string; entityId: string; summary: string },
) {
  await ex.insert(activity).values(entry);
}
