import { db } from "@/server/db";
import { FRAUD } from "@/config/fraud";
import { runFraudScan } from "@/server/services/fraud";
import { isLeader } from "@/server/cluster/node";

const g = globalThis as unknown as { __fraudTimer?: ReturnType<typeof setInterval>; __fraudRunning?: boolean };

export function startFraudScans() {
  if (g.__fraudTimer) return;
  const run = async () => {
    if (g.__fraudRunning || !isLeader()) return;
    g.__fraudRunning = true;
    try {
      const r = await runFraudScan(db);
      if (r.added || r.reopened) console.log(`[fraud] ${r.added} new alert(s), ${r.reopened} reopened`);
    } catch (e) {
      console.error("[fraud] scan failed", e);
    } finally {
      g.__fraudRunning = false;
    }
  };
  setTimeout(run, 60_000).unref?.();
  g.__fraudTimer = setInterval(run, FRAUD.scanEveryMinutes * 60_000);
  g.__fraudTimer.unref?.();
}
