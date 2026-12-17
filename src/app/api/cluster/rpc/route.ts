import { fromCluster } from "@/server/cluster/forward";
import { clusterNode } from "@/server/cluster/node";
import { LEADER_OPS, type LeaderOp } from "@/server/cluster/ops";
import { isDomainError } from "@/lib/errors";

export async function POST(req: Request) {
  if (!fromCluster(req)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!clusterNode().isLeader()) return Response.json({ ok: false, notLeader: true }, { status: 503, headers: { "x-gc-not-leader": "1" } });
  const { op, args } = (await req.json().catch(() => ({}))) as { op?: string; args?: unknown };
  if (!op || !Object.hasOwn(LEADER_OPS, op)) return Response.json({ error: "unknown operation" }, { status: 400 });
  try {
    const result = await (LEADER_OPS[op as LeaderOp] as (a: unknown) => Promise<unknown>)(args);
    return Response.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (isDomainError(e)) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error(`[cluster] ${op} failed`, e);
    return Response.json({ ok: false, error: "internal error" }, { status: 500 });
  }
}
