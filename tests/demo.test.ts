import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { balanceAdjustments, plans, positions, terminalSessions, tradingAccounts, users } from "@/server/db/schema";
import { DEMO_BALANCE, DEMO_USER_ID, deleteDemoAccounts, findDemoAccount, openDemoAccount, staleGuestDemos } from "@/server/services/demo";
import { listAccounts, listUserAccounts } from "@/server/services/accounts";
import { listOrders } from "@/server/services/orders";
import { listPlans } from "@/server/services/plans";
import { listUsers } from "@/server/services/users";
import { adminOverview } from "@/server/services/stats";
import { ticketAccountOptions } from "@/server/services/tickets";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine } from "@/server/trading/engine";

let seq = 0;
async function trader() {
  seq++;
  const [u] = await db.insert(users).values({ name: `d${seq}`, email: `d${seq}@demo.test`, passwordHash: "x" }).returning();
  return u;
}

describe("demo accounts", () => {
  it("give each trader one practice account, kept out of challenges, lists and business numbers", async () => {
    await db.insert(plans).values({ name: "چالش", accountSize: 5000, priceCents: 4900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 });
    const before = await adminOverview(db);
    const u = await trader();
    const a = await openDemoAccount(db, u.id);
    expect(a).toMatchObject({ userId: u.id, phase: "demo", status: "active", startingBalance: DEMO_BALANCE, balanceCents: DEMO_BALANCE * 100 });
    expect(a.login).toMatch(/^D\d{7}$/);
    expect((await openDemoAccount(db, u.id)).id).toBe(a.id);
    expect((await findDemoAccount(db, u.id))?.id).toBe(a.id);

    expect(await listUserAccounts(db, u.id)).toHaveLength(0);
    expect((await listAccounts(db)).some((x) => x.id === a.id)).toBe(false);
    expect((await listOrders(db)).some((o) => o.status === "demo")).toBe(false);
    expect((await listPlans(db)).some((p) => p.id === "demo-plan")).toBe(false);
    expect((await listUsers(db)).some((x) => x.id === DEMO_USER_ID)).toBe(false);
    expect((await listUsers(db)).find((x) => x.id === u.id)?.accounts).toBe(0);
    const options = await ticketAccountOptions(db, u.id);
    expect(Object.values(options).flat().some((o) => o.id === a.id)).toBe(false);
    const after = await adminOverview(db);
    expect(after.accounts).toEqual(before.accounts);
  });

  it("give a visitor one of their own, removed once a day old and no longer open in a browser", async () => {
    const day = 86_400_000;
    const g1 = await openDemoAccount(db, null);
    const g2 = await openDemoAccount(db, null);
    expect(g1.userId).toBe(DEMO_USER_ID);
    expect(g1.id).not.toBe(g2.id);
    const later = new Date(Date.now() + 2 * day);
    await db.insert(terminalSessions).values({ id: `s-${g2.id}`, accountId: g2.id, expiresAt: new Date(Date.now() + 7 * day) });
    expect(await staleGuestDemos(db, new Date())).toEqual([]);
    const stale = await staleGuestDemos(db, later);
    expect(stale).toContain(g1.id);
    expect(stale).not.toContain(g2.id);
    expect(await deleteDemoAccounts(db, stale)).toBe(stale.length);
    expect(await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, g1.id))).toHaveLength(0);
    const u = await trader();
    const mine = await openDemoAccount(db, u.id);
    await db.update(tradingAccounts).set({ phase: "phase1" }).where(eq(tradingAccounts.id, mine.id));
    expect(await deleteDemoAccounts(db, [mine.id])).toBe(0);
  });
});

describe("demo accounts on the platform", () => {
  const quietFeed = (): Feed => ({
    id: "dukascopy",
    live: true,
    supports: () => true,
    setSymbols: () => {},
    onQuote: () => {},
    history: async () => [],
    status: () => ({ id: "dukascopy", connected: true, lastTickAt: null, error: null }),
    stop: () => {},
  });
  let clock = Date.UTC(2026, 9, 7, 10);
  let hub: MarketHub;
  let engine: TradingEngine;
  const quote = (bid: number) => hub.push({ symbol: "EURUSD", bid, ask: bid + 0.0001, time: clock } satisfies Quote);
  beforeEach(() => {
    clock = Date.UTC(2026, 9, 7, 10);
    hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
    engine = new TradingEngine(hub, db, () => clock);
    hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
  });

  it("keep trading past the daily profit cap, and fill up again when the money runs out", async () => {
    const a = await openDemoAccount(db, (await trader()).id);
    quote(1.1);
    const pos = await engine.placeMarket(a.id, { symbol: "EURUSD", side: "buy", volume: 8, sl: null, tp: null });
    quote(1.104);
    let snap = await engine.snapshot(a.id);
    expect(snap.positions).toHaveLength(1);
    expect(snap.capReachedToday).toBe(false);

    quote(1.0870);
    await engine.flush();
    snap = await engine.snapshot(a.id);
    expect(snap.positions).toHaveLength(0);
    expect(snap.status).toBe("active");
    expect(snap.balanceCents).toBe(DEMO_BALANCE * 100);
    const [closed] = await db.select().from(positions).where(eq(positions.id, pos.id));
    expect(closed).toMatchObject({ status: "closed", closeReason: "demo_refill" });
    const [row] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, a.id));
    expect(row).toMatchObject({ status: "active", balanceCents: DEMO_BALANCE * 100 });
    const adj = await db.select().from(balanceAdjustments).where(and(eq(balanceAdjustments.accountId, a.id)));
    expect(adj).toHaveLength(1);
    expect(adj[0].amountCents).toBeGreaterThan(DEMO_BALANCE * 100 - 1);
    expect(adj[0].reason).toContain("دمو");

    await expect(engine.placeMarket(a.id, { symbol: "EURUSD", side: "sell", volume: 1, sl: null, tp: null })).resolves.toMatchObject({ side: "sell" });
  });
});
