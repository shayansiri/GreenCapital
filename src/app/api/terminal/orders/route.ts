import { accountOf, body, forAccount, idOf, json, orderEditSchema, orderSchema, requestKey } from "@/server/trading/http";
import { clientInfo } from "@/server/request";


export async function POST(req: Request) {
  const accountId = accountOf(req);
  return forAccount(accountId, { trade: true, req }, async (_a, { engine }) => {
    const input = orderSchema.parse(await body(req));
    const client = await clientInfo();
    const key = requestKey(req);
    if (input.kind === "market") {
      const position = await engine.placeMarket(accountId, input, client, key);
      return json({ position, account: await engine.snapshot(accountId) }, 201);
    }
    const order = await engine.placePending(accountId, input, client, key);
    return json({ order, account: await engine.snapshot(accountId) }, 201);
  });
}

export async function PATCH(req: Request) {
  const accountId = accountOf(req);
  return forAccount(accountId, { trade: true, req }, async (_a, { engine }) => {
    const order = await engine.modifyOrder(accountId, idOf(req), orderEditSchema.parse(await body(req)));
    return json({ order, account: await engine.snapshot(accountId) });
  });
}

export async function DELETE(req: Request) {
  const accountId = accountOf(req);
  return forAccount(accountId, { trade: true, req }, async (_a, { engine }) => {
    await engine.cancelOrder(accountId, idOf(req), requestKey(req));
    return json({ ok: true, account: await engine.snapshot(accountId) });
  });
}
