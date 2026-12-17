import { sql } from "drizzle-orm";
import { db } from "@/server/db";
import { clusterNode } from "@/server/cluster/node";

export async function GET(req: Request) {
  const node = clusterNode();
  let dbOk = true;
  try {
    await db.run(sql`select 1`);
  } catch {
    dbOk = false;
  }
  const wantLeader = new URL(req.url).searchParams.get("role") === "leader";
  const ok = dbOk && (!wantLeader || node.isLeader());
  return Response.json(
    { ok, db: dbOk, node: node.config.enabled ? node.config.nodeId : null, role: node.role, term: node.role === "leader" ? node.term : undefined, leader: node.leader?.nodeId ?? null },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
