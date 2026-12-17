import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { clusterLeases, plans, positions, tradeOrders, tradingAccounts, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { assignCredentials } from "@/server/services/accounts";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine, requestScopedId } from "@/server/trading/engine";
import { ENGINE_LEASE, FencedError, assertHolder, dbNow, holder, release, renew, tryAcquire } from "@/server/cluster/lease";

const clock = Date.UTC(2026, 9, 7, 10, 0);
const now = () => clock;

function quietFeed(): Feed {
  return {
    id: "dukascopy",
    live: true,
    supports: () => true,
    setSymbols: () => {},
    onQuote: () => {},
    history: async () => [],
    status: () => ({ id: "dukascopy", connected: true, lastTickAt: null, error: null }),
    stop: () => {},
  };
}

let seq = 0;
async function activeAccount() {
  seq++;
  const [user] = await db.insert(users).values({ name: `c${seq}`, email: `c${seq}@cluster.test`, passwordHash: "x" }).returning();
  const [admin] = await db.insert(users).values({ name: `ca${seq}`, email: `ca${seq}@cluster.test`, passwordHash: "x", role: "admin" }).returning();
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش", accountSize: 10_000, priceCents: 8_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 })
    .returning();
  const { account } = await purchaseChallenge(db, { userId: user.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
  await assignCredentials(db, { accountId: account.id, adminId: admin.id, login: `8${String(seq).padStart(7, "0")}`, password: "pw-1234", server: "GreenCapital-Live" });
  return account.id;
}

function server(opts: ConstructorParameters<typeof TradingEngine>[4] = {}) {
  const hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
  const engine = new TradingEngine(hub, db, now, undefined, opts);
  hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
  hub.push({ symbol: "EURUSD", bid: 1.1, ask: 1.1001, time: clock });
  return { hub, engine };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const positionsOf = (accountId: string) => db.select().from(positions).where(eq(positions.accountId, accountId));

beforeEach(async () => {
  await db.delete(clusterLeases);
});

describe("cluster lease", () => {
  it("lets one server hold it at a time, by the database's clock, and passes it on when it runs out or is given up", async () => {
    const t = await dbNow(db);
    expect(Math.abs(t - Date.now())).toBeLessThan(5_000);

    expect(await tryAcquire(db, ENGINE_LEASE, "a", "http://a:3000", 300)).toBe(1);
    expect(await tryAcquire(db, ENGINE_LEASE, "b", "http://b:3000", 300)).toBeNull();
    expect(await holder(db, ENGINE_LEASE)).toMatchObject({ nodeId: "a", nodeUrl: "http://a:3000", term: 1 });
    expect(await renew(db, ENGINE_LEASE, "a", 1, 300)).toBe(true);

    await sleep(450);
    expect(await holder(db, ENGINE_LEASE)).toBeNull();
    expect(await tryAcquire(db, ENGINE_LEASE, "b", "http://b:3000", 10_000)).toBe(2);
    expect(await renew(db, ENGINE_LEASE, "a", 1, 300)).toBe(false);
    await expect(assertHolder(db, ENGINE_LEASE, "a", 1)).rejects.toBeInstanceOf(FencedError);
    await expect(assertHolder(db, ENGINE_LEASE, "b", 2)).resolves.toBeUndefined();

    await release(db, ENGINE_LEASE, "b", 2);
    expect(await tryAcquire(db, ENGINE_LEASE, "a", "http://a:3000", 10_000)).toBe(3);
  });
});

describe("trading across a takeover", () => {
  it("refuses every write of a leader that lost the lease, and its trader is told the trade was not made", async () => {
    const accountId = await activeAccount();
    expect(await tryAcquire(db, ENGINE_LEASE, "a", "http://a:3000", 300)).toBe(1);
    let fenced = 0;
    const a = server({ fence: (tx) => assertHolder(tx, ENGINE_LEASE, "a", 1), onFenced: () => fenced++ });
    const first = await a.engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 0.1 });
    expect((await positionsOf(accountId)).map((p) => p.id)).toEqual([first.id]);

    await sleep(450);
    expect(await tryAcquire(db, ENGINE_LEASE, "b", "http://b:3000", 10_000)).toBe(2);
    await expect(a.engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 0.2 })).rejects.toThrow("ثبت معامله در پایگاه داده انجام نشد");
    expect(fenced).toBeGreaterThan(0);
    expect(await positionsOf(accountId)).toHaveLength(1);

    const b = server({ fence: (tx) => assertHolder(tx, ENGINE_LEASE, "b", 2) });
    const snap = await b.engine.snapshot(accountId);
    expect(snap.positions.map((p) => [p.id, p.volume])).toEqual([[first.id, 0.1]]);
    a.engine.stop();
    b.engine.stop();
  });

  it("answers a repeated request with what the first one did, on the same server or the next one, never doing it twice", async () => {
    const accountId = await activeAccount();
    const a = server();

    const [p1, p2] = await Promise.all([
      a.engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 }, null, "key-open-000001"),
      a.engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 }, null, "key-open-000001"),
    ]);
    expect(p1.id).toBe(requestScopedId(accountId, "key-open-000001", "open"));
    expect(p2.id).toBe(p1.id);
    const pending = await a.engine.placePending(accountId, { symbol: "EURUSD", type: "buy_limit", volume: 0.5, price: 1.09 }, null, "key-order-00001");
    const part = await a.engine.closePosition(accountId, p1.id, 0.4, null, "key-close-00001");
    expect(part.volume).toBe(0.4);

    a.engine.stop();
    const b = server();
    const again = await b.engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 }, null, "key-open-000001");
    expect(again.id).toBe(p1.id);
    expect((await b.engine.placePending(accountId, { symbol: "EURUSD", type: "buy_limit", volume: 0.5, price: 1.09 }, null, "key-order-00001")).id).toBe(pending.id);
    const partAgain = await b.engine.closePosition(accountId, p1.id, 0.4, null, "key-close-00001");
    expect(partAgain).toMatchObject({ id: part.id, volume: 0.4 });

    const rows = await positionsOf(accountId);
    expect(rows.map((r) => [r.status, r.volume]).sort()).toEqual([
      ["closed", 0.4],
      ["open", 0.6],
    ]);
    expect(await db.select().from(tradeOrders).where(eq(tradeOrders.accountId, accountId))).toHaveLength(1);
    const [acc] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId));
    expect(acc.balanceCents).toBe(10_000_00 + part.profitCents - part.commissionCents);

    await b.engine.cancelOrder(accountId, pending.id, "key-cancel-0001");
    await expect(b.engine.cancelOrder(accountId, pending.id, "key-cancel-0001")).resolves.toBeUndefined();
    const whole = await b.engine.closePosition(accountId, p1.id, undefined, null, "key-close-00002");
    expect(await b.engine.closePosition(accountId, p1.id, undefined, null, "key-close-00002")).toMatchObject({ id: whole.id, volume: 0.6 });
    const other = await b.engine.placeMarket(accountId, { symbol: "EURUSD", side: "sell", volume: 0.1 }, null, "key-open-000002");
    expect(other.id).not.toBe(p1.id);
    expect(await positionsOf(accountId)).toHaveLength(3);
    b.engine.stop();
  });
});
