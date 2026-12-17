import { db } from "@/server/db";
import { startLeaderPlatform, stopLeaderPlatform } from "@/server/trading";
import { dbNow } from "./lease";
import { clusterNode } from "./node";

export function startCluster() {
  const node = clusterNode();
  console.log(`[cluster] ${node.config.nodeId} joining (lease ${node.config.leaseMs} ms, reachable at ${node.config.nodeUrl})`);
  node.start({
    lead: async (term) => {
      const revBase = (await dbNow(db)) * 1000;
      await startLeaderPlatform({
        revBase,
        fence: (tx) => node.fence(tx, term),
        onFenced: () => void node.stepDown("a write was refused: another server holds the lease"),
      });
    },
    stepDown: () => stopLeaderPlatform(),
  });
  if (process.env.GC_WORKERS && typeof process.send === "function") {
    process.on("message", (m: { t?: string; nodeId?: unknown }) => {
      if (m?.t === "gc:dead" && typeof m.nodeId === "string") void node.forgetDead(m.nodeId).catch((e) => console.error("[cluster] taking over failed", e));
    });
  }
  let leaving = false;
  const leave = () => {
    if (leaving) return;
    leaving = true;
    void node.shutdown().catch((e) => console.error("[cluster] handing over failed", e));
  };
  process.once("SIGTERM", leave);
  process.once("SIGINT", leave);
}
