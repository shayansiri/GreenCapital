export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    if (process.env.GC_WORKERS && typeof process.send === "function") process.once("disconnect", () => process.kill(process.pid, "SIGTERM"));
    const { migrateDatabase } = await import("./server/db/migrate");
    try {
      await migrateDatabase();
    } catch (e) {
      console.error("[db] applying migrations failed; run `npm run db:migrate` for details", e);
      return;
    }
    const { prepareMarketNetwork } = await import("./server/trading/net");
    await prepareMarketNetwork();
    const { clusterEnabled } = await import("./server/cluster/config");
    if (clusterEnabled()) {
      const { startCluster } = await import("./server/cluster/runtime");
      startCluster();
    } else {
      const { platform } = await import("./server/trading");
      platform();
    }
    const { startFraudScans } = await import("./server/fraud-scheduler");
    startFraudScans();
    const { startRateUpdates } = await import("./server/rate-scheduler");
    startRateUpdates();
    const { startVarizaSweep } = await import("./server/variza-scheduler");
    startVarizaSweep();
    if (process.env.NODE_ENV === "development") {
      const { warmUpDevServer } = await import("./server/dev-warmup");
      warmUpDevServer();
    }
  }
}
