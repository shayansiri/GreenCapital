import { accountOf, body, forAccount, idOf, json, requestKey, stopsSchema } from "@/server/trading/http";
import { clientInfo } from "@/server/request";


export async function PATCH(req: Request) {
  const accountId = accountOf(req);
  return forAccount(accountId, { trade: true, req }, async (_a, { engine }) => {
    const position = await engine.modifyPosition(accountId, idOf(req), stopsSchema.parse(await body(req)));
    return json({ position, account: await engine.snapshot(accountId) });
  });
}

export async function DELETE(req: Request) {
  const accountId = accountOf(req);
  return forAccount(accountId, { trade: true, req }, async (_a, { engine }) => {
    const url = new URL(req.url);
    const client = await clientInfo();
    if (url.searchParams.get("all") === "1") {
      await engine.closeAll(accountId, client);
      return json({ ok: true, account: await engine.snapshot(accountId) });
    }
    const v = url.searchParams.get("volume");
    const closed = await engine.closePosition(accountId, idOf(req), v ? Number(v) : undefined, client, requestKey(req));
    return json({ closed, account: await engine.snapshot(accountId) });
  });
}
