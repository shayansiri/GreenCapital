import { accountOf, forAccount, json } from "@/server/trading/http";

export async function GET(req: Request) {
  const accountId = accountOf(req);
  return forAccount(accountId, { trade: false, req }, async (access, { engine, hub }) =>
    json({ account: await engine.snapshot(accountId), canTrade: access.canTrade, simulated: hub.simulated, feeds: hub.status() }),
  );
}
