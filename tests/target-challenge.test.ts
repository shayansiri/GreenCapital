import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { discountCodes, orders, positions, tickets, tradingAccounts, users } from "@/server/db/schema";
import { paidOrderPath, purchaseChallenge } from "@/server/services/orders";
import { listPlans } from "@/server/services/plans";
import { accountCounts } from "@/server/services/account-limits";
import { expireIdleTargetRounds, myTargetChallenges, targetLimitReason } from "@/server/services/target";
import { approveTicket, createTicket, ticketAccountOptions } from "@/server/services/tickets";
import { targetPrizeCents, TARGET_ROUND_DAYS } from "@/lib/target";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine } from "@/server/trading/engine";

let clock = Date.UTC(2026, 9, 7, 10, 0);
const now = () => clock;
const DAY = 86_400_000;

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
async function trader() {
  seq++;
  const [user] = await db.insert(users).values({ name: `tc${seq}`, email: `tc${seq}@target.test`, passwordHash: "x" }).returning();
  return user;
}
async function admin() {
  seq++;
  const [a] = await db.insert(users).values({ name: `ad${seq}`, email: `ad${seq}@target.test`, passwordHash: "x", role: "admin" }).returning();
  return a;
}
const buy = (userId: string, planId: string, discountCode?: string) =>
  purchaseChallenge(db, { userId, planId, acceptTerms: true, paymentMethod: "usdt_trc20", discountCode });
const accountOf = async (id: string) => (await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, id)))[0];

let hub: MarketHub;
let engine: TradingEngine;
const quote = (symbol: string, bid: number, ask: number) => {
  clock += 60_000;
  return hub.push({ symbol, bid, ask, time: clock } satisfies Quote);
};

beforeEach(() => {
  clock = Date.UTC(2026, 9, 7, 10, 0);
  hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
  engine = new TradingEngine(hub, db, now);
  hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
});

async function tradeTo(accountId: string, bid: number) {
  quote("EURUSD", 1.1, 1.1001);
  const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 0.1 });
  quote("EURUSD", bid, bid + 0.0001);
  await engine.flush();
  return pos;
}

describe("target challenge («چالش هدف»)", () => {
  it("has its six sizes for sale, apart from the challenges", async () => {
    const target = await listPlans(db, { kind: "target", activeOnly: true });
    expect(target.map((p) => [p.id, p.accountSize, p.priceCents])).toEqual([
      ["target-50", 500, 500],
      ["target-100", 1000, 1000],
      ["target-250", 2500, 2200],
      ["target-500", 5000, 4500],
      ["target-1000", 10000, 8500],
      ["target-2000", 20000, 15900],
    ]);
    for (const p of target) {
      expect(p).toMatchObject({ kind: "target", phase1Target: 10, phase2Target: 10, maxTotalLoss: 4, maxDailyLoss: 100, minTradingDays: 0, profitCapEnabled: false });
      expect(p).toMatchObject({ floatingRiskEnabled: true, floatingRiskPct: 2, floatingRiskPhases: "target1,target2", floatingRiskAction: "close" });
      expect(targetPrizeCents(p.accountSize, JSON.stringify({ phase2Target: p.phase2Target }))).toBe(p.accountSize * 10);
    }
    expect(target.find((p) => p.id === "target-50")?.perUserLimit).toBe(1);
    expect((await listPlans(db)).some((p) => p.kind === "target")).toBe(false);
  });

  it("opens its challenge round at once, outside the challenge account limit", async () => {
    const user = await trader();
    const { order, account } = await buy(user.id, "target-100");
    expect(account).toMatchObject({ phase: "target1", status: "active", startingBalance: 1000 });
    expect(account.login).toBeTruthy();
    expect(await paidOrderPath(db, order.id)).toBe(`/dashboard/target?purchased=${order.id}`);
    expect(await accountCounts(db, user.id)).toMatchObject({ challenges: 0, paying: 0 });
  });

  it("sells the first-time one once, and each size five times in 30 days", async () => {
    const user = await trader();
    await buy(user.id, "target-50");
    await expect(buy(user.id, "target-50")).rejects.toThrow("فقط یک بار");
    for (let i = 0; i < 5; i++) await buy(user.id, "target-250");
    await expect(buy(user.id, "target-250")).rejects.toThrow("حداکثر ۵ بار در ۳۰ روز");
    await buy(user.id, "target-500");
    const plan = (await listPlans(db, { kind: "target" })).find((p) => p.id === "target-250")!;
    expect(await targetLimitReason(db, user.id, plan, new Date(Date.now() + 31 * DAY))).toBeNull();
    const other = await trader();
    await db.insert(orders).values({ userId: other.id, planId: "target-50", amountCents: 500, listPriceCents: 500, paymentMethod: "tetraminator", termsVersion: "x", termsAcceptedAt: new Date(), rulesSnapshot: "{}" });
    const starter = (await listPlans(db, { kind: "target" })).find((p) => p.id === "target-50")!;
    expect(await targetLimitReason(db, other.id, starter)).toContain("فقط یک بار");
    expect(await targetLimitReason(db, other.id, starter, new Date(Date.now() + 3 * 3_600_000))).toBeNull();
  });

  it("takes only a discount code made for it", async () => {
    const user = await trader();
    await db.insert(discountCodes).values([
      { code: "ALL20", kind: "percent", value: 20 },
      { code: "TARGET20", kind: "percent", value: 20, planIds: JSON.stringify(["target-100"]) },
    ]);
    await expect(buy(user.id, "target-100", "ALL20")).rejects.toThrow("برای چالش هدف نیست");
    const { order } = await buy(user.id, "target-100", "TARGET20");
    expect(order.amountCents).toBe(800);
  });

  it("passes a round the moment its equity reaches the target, opens the payout round, and pays the prize once", async () => {
    const user = await trader();
    const boss = await admin();
    const { order, account } = await buy(user.id, "target-100");

    quote("EURUSD", 1.1, 1.1001);
    const snap = await engine.snapshot(account.id);
    expect(snap.floors).toEqual({ daily: 0, total: 960_00 });
    expect(snap.floatingRisk).toMatchObject({ pct: 2, limitCents: 20_00, action: "close" });
    expect(snap.profitCapCents).toBeNull();
    expect(snap.rules.target).toBe(10);
    expect(snap.roundEndsAt).toBe(+(await accountOf(account.id)).credentialsAssignedAt! + TARGET_ROUND_DAYS * DAY);

    const pos = await tradeTo(account.id, 1.1102);
    const [closed] = await db.select().from(positions).where(eq(positions.id, pos.id));
    expect(closed).toMatchObject({ status: "closed", closeReason: "target" });
    expect(await accountOf(account.id)).toMatchObject({ status: "passed", balanceCents: 1100_50 });
    const [payout] = await db.select().from(tradingAccounts).where(and(eq(tradingAccounts.orderId, order.id), eq(tradingAccounts.phase, "target2")));
    expect(payout).toMatchObject({ status: "active", parentId: account.id, startingBalance: 1000 });
    expect(payout.login).toBeTruthy();
    await expect(engine.placeMarket(account.id, { symbol: "EURUSD", side: "buy", volume: 0.1 })).rejects.toThrow("فعال نیست");

    await tradeTo(payout.id, 1.1102);
    expect(await accountOf(payout.id)).toMatchObject({ status: "passed" });
    const [mine] = await myTargetChallenges(db, user.id);
    expect(mine).toMatchObject({ orderId: order.id, prizeCents: 100_00, prize: null });
    expect(mine.rounds.map((r) => [r.phase, r.status])).toEqual([
      ["target1", "passed"],
      ["target2", "passed"],
    ]);

    const options = await ticketAccountOptions(db, user.id);
    expect(options.target_prize).toEqual([expect.objectContaining({ id: payout.id, prizeCents: 100_00, blockedReason: expect.stringContaining("احراز هویت") })]);
    expect(options.kyc.map((o) => o.id)).toContain(payout.id);
    await db.update(users).set({ kycStatus: "verified" }).where(eq(users.id, user.id));
    const wallet = { payoutMethod: "usdt_trc20", payoutAddress: `T${"a".repeat(33)}` };
    await expect(createTicket(db, { userId: user.id, type: "target_prize", accountId: payout.id, body: "", payoutMethod: "usdt_trc20", payoutAddress: "nope" })).rejects.toThrow(
      "TRC20",
    );
    const ticket = await createTicket(db, { userId: user.id, type: "target_prize", accountId: payout.id, body: "", ...wallet });
    expect(ticket).toMatchObject({ amountCents: 100_00, payoutMethod: "usdt_trc20" });
    await expect(createTicket(db, { userId: user.id, type: "target_prize", accountId: payout.id, body: "", ...wallet })).rejects.toThrow();
    await approveTicket(db, { ticketId: ticket.id, adminId: boss.id, note: "TX-1" });
    expect(await accountOf(payout.id)).toMatchObject({ status: "closed" });
    const [paid] = await db.select().from(tickets).where(eq(tickets.id, ticket.id));
    expect(paid).toMatchObject({ status: "approved", amountCents: 100_00 });
    expect((await ticketAccountOptions(db, user.id)).target_prize).toEqual([]);
    expect((await myTargetChallenges(db, user.id))[0].prize).toMatchObject({ status: "approved", amountCents: 100_00 });
  });

  it("closes positions at the floating risk without failing, and fails at the fixed loss limit", async () => {
    const user = await trader();
    const { account } = await buy(user.id, "target-100");
    await tradeTo(account.id, 1.098);
    expect(await accountOf(account.id)).toMatchObject({ status: "active" });
    const rows = await db.select().from(positions).where(eq(positions.accountId, account.id));
    expect(rows.map((r) => r.closeReason)).toEqual(["floating_risk"]);
    const second = await tradeTo(account.id, 1.099);
    await engine.closePosition(account.id, second.id);
    await engine.flush();
    expect(await accountOf(account.id)).toMatchObject({ status: "active", balanceCents: 967_00 });
    await tradeTo(account.id, 1.0985);
    expect(await accountOf(account.id)).toMatchObject({ status: "failed", statusNote: expect.stringContaining("حد ضرر کلی") });
  });

  it("closes a round unpassed when its 90 days run out", async () => {
    const user = await trader();
    const { account } = await buy(user.id, "target-250");
    await db
      .update(tradingAccounts)
      .set({ credentialsAssignedAt: new Date(clock - 91 * DAY) })
      .where(eq(tradingAccounts.id, account.id));
    quote("EURUSD", 1.1, 1.1001);
    await expect(engine.placeMarket(account.id, { symbol: "EURUSD", side: "buy", volume: 0.1 })).rejects.toThrow("مهلت ۹۰ روزه");
    await engine.flush();
    expect(await accountOf(account.id)).toMatchObject({ status: "failed", statusNote: expect.stringContaining("مهلت ۹۰ روزه مرحله چالش") });

    const { account: idle } = await buy(user.id, "target-250");
    await db
      .update(tradingAccounts)
      .set({ credentialsAssignedAt: new Date(Date.now() - 91 * DAY) })
      .where(eq(tradingAccounts.id, idle.id));
    expect(await expireIdleTargetRounds(db, new Date())).toBe(1);
    expect(await accountOf(idle.id)).toMatchObject({ status: "failed" });
  });
});
