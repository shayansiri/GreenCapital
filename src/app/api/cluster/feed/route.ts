import { fromCluster } from "@/server/cluster/forward";
import { clusterNode } from "@/server/cluster/node";
import { leaderFeeds } from "@/server/cluster/feed";
import { currentPlatform } from "@/server/trading";
import { notLeader } from "@/server/trading/http";

export async function GET(req: Request) {
  if (!fromCluster(req)) return Response.json({ error: "forbidden" }, { status: 403 });
  const p = currentPlatform();
  if (!clusterNode().isLeader() || !p) return notLeader();
  await p.ready;
  return leaderFeeds().open(p, req.signal);
}
