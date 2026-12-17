const ROUTES = [
  "/login",
  "/register",
  "/forgot-password",
  "/dashboard",
  "/dashboard/new-challenge",
  "/dashboard/billing",
  "/dashboard/tickets",
  "/dashboard/tickets/new",
  "/dashboard/tickets/warmup",
  "/dashboard/profile",
  "/trade",
  "/trade/login",
  "/trade/warmup",
  "/api/terminal/state",
  "/api/terminal/stream",
  "/api/terminal/candles",
  "/api/terminal/orders",
  "/api/terminal/positions",
  "/api/terminal/history",
  "/admin",
  "/admin/credentials",
  "/admin/tickets",
  "/admin/tickets/warmup",
  "/admin/accounts",
  "/admin/accounts/warmup",
  "/admin/users",
  "/admin/users/warmup",
  "/admin/orders",
  "/admin/plans",
  "/admin/discounts",
  "/admin/trading",
  "/",
];

export function warmUpDevServer() {
  if (process.env.DEV_WARMUP === "0") return;
  const origin = `http://localhost:${process.env.PORT || 3000}`;
  setTimeout(async () => {
    const started = Date.now();
    for (const path of ROUTES) {
      try {
        const res = await fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(180_000) });
        await res.body?.cancel();
      } catch {
        return;
      }
    }
    console.log(`[dev] pages and API routes compiled in the background in ${Math.round((Date.now() - started) / 1000)}s`);
  }, 2000);
}
