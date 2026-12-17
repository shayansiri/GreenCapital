import { db } from "@/server/db";
import { isLeader } from "@/server/cluster/node";
import { sweepVariza } from "@/server/services/variza-sweep";

const g = globalThis as unknown as { __varizaTimer?: ReturnType<typeof setInterval>; __varizaRunning?: boolean };

export function startVarizaSweep() {
  if (g.__varizaTimer) return;
  const run = async () => {
    if (g.__varizaRunning || !isLeader()) return;
    g.__varizaRunning = true;
    try {
      await sweepVariza(db);
    } catch (e) {
      console.error("[variza] sweep failed", e instanceof Error ? e.message : e);
    } finally {
      g.__varizaRunning = false;
    }
  };
  g.__varizaTimer = setInterval(run, 60_000);
  g.__varizaTimer.unref?.();
}
