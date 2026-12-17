import { db } from "@/server/db";
import { isLeader } from "@/server/cluster/node";
import { getSiteSettings } from "@/server/services/site-settings";
import { rateDue, refreshDollarRate } from "@/server/services/dollar-rate";

const g = globalThis as unknown as { __rateTimer?: ReturnType<typeof setInterval>; __rateRunning?: boolean };

export function startRateUpdates() {
  if (g.__rateTimer) return;
  const run = async () => {
    if (g.__rateRunning || !isLeader()) return;
    g.__rateRunning = true;
    try {
      const { rate } = (await getSiteSettings(db)).payments;
      if (!rateDue(rate)) return;
      const r = await refreshDollarRate(db);
      if (r.ok) console.log(`[rate] dollar ${r.rate} Toman (${r.source} ${Math.round(r.market)})`);
      else if (!r.skipped) console.warn(`[rate] not updated, kept ${r.rate}: ${r.error}`);
    } catch (e) {
      console.error("[rate] update failed", e);
    } finally {
      g.__rateRunning = false;
    }
  };
  setTimeout(run, 20_000).unref?.();
  g.__rateTimer = setInterval(run, 60_000);
  g.__rateTimer.unref?.();
}
