import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { balanceAdjustments, newsEvents, plans, positions, tradeOrders, tradingAccounts, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { assignCredentials } from "@/server/services/accounts";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine, type EngineEvent } from "@/server/trading/engine";

let clock = Date.UTC(2026, 9, 7, 10, 0);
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
async function activeAccount(planOverrides: Partial<typeof plans.$inferInsert> = {}) {
  seq++;
  const [user] = await db.insert(users).values({ name: `t${seq}`, email: `t${seq}@engine.test`, passwordHash: "x" }).returning();
  const [admin] = await db.insert(users).values({ name: `a${seq}`, email: `a${seq}@engine.test`, passwordHash: "x", role: "admin" }).returning();
  const [plan] = await db
    .insert(plans)
    .values({
      name: "چالش ۱۰۰ هزار دلاری",
      accountSize: 100_000,
      priceCents: 49_900,
      phase1Target: 8,
      phase2Target: 5,
      maxDailyLoss: 5,
      maxTotalLoss: 10,
      minTradingDays: 2,
      leverage: "1:100",
      profitSplit: 80,
      ...planOverrides,
    })
    .returning();
  const { account } = await purchaseChallenge(db, { userId: user.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
  await assignCredentials(db, { accountId: account.id, adminId: admin.id, login: `9${String(seq).padStart(7, "0")}`, password: "pw-1234", server: "GreenCapital-Live" });
  return { accountId: account.id, adminId: admin.id };
}

let hub: MarketHub;
let engine: TradingEngine;
let events: EngineEvent[];
const quote = (symbol: string, bid: number, ask: number) => {
  clock += 60_000;
  return hub.push({ symbol, bid, ask, time: clock } satisfies Quote);
};

async function setPlanRisk(accountId: string, change: Partial<typeof plans.$inferInsert>) {
  const [acc] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId));
  await db.update(plans).set(change).where(eq(plans.id, acc.planId));
  await engine.sync();
}

beforeEach(() => {
  clock = Date.UTC(2026, 9, 7, 10, 0);
  hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
  engine = new TradingEngine(hub, db, now);
  hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
  events = [];
});

const balanceOf = async (id: string) => (await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, id)))[0];

describe("trading engine", () => {
  it("opens at the ask, closes at its target and books profit minus commission", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1, sl: 1.095, tp: 1.11 });
    expect(pos.openPrice).toBe(1.1001);

    quote("EURUSD", 1.105, 1.1051);
    const snap = await engine.snapshot(accountId);
    expect(snap.equityCents).toBe(100_000_00 + 490_00 - 5_00);
    expect(snap.marginCents).toBe(1100_10);

    quote("EURUSD", 1.11, 1.1101);
    await engine.flush();
    const [closed] = await db.select().from(positions).where(eq(positions.id, pos.id));
    expect(closed).toMatchObject({ status: "closed", closeReason: "tp", closePrice: 1.11, profitCents: 990_00, commissionCents: 5_00 });
    expect((await balanceOf(accountId)).balanceCents).toBe(100_000_00 + 985_00);
  });

  it("closes part of a position and keeps the rest open", async () => {
    const { accountId } = await activeAccount();
    quote("XAUUSD", 2650, 2650.3);
    const pos = await engine.placeMarket(accountId, { symbol: "XAUUSD", side: "sell", volume: 2 });
    quote("XAUUSD", 2640, 2640.3);
    const part = await engine.closePosition(accountId, pos.id, 0.5);
    expect(part.volume).toBe(0.5);
    expect(part.profitCents).toBe(Math.round((2650 - 2640.3) * 0.5 * 100 * 100));
    const snap = await engine.snapshot(accountId);
    expect(snap.positions).toHaveLength(1);
    expect(snap.positions[0].volume).toBe(1.5);
    await engine.flush();
    const rows = await db.select().from(positions).where(eq(positions.accountId, accountId));
    expect(rows.map((r) => [r.status, r.volume]).sort()).toEqual([
      ["closed", 0.5],
      ["open", 1.5],
    ]);
  });

  it("keeps the IP and browser each position was opened from, through partial closes, fills and restarts", async () => {
    const { accountId } = await activeAccount();
    const phone = { ip: "5.120.33.7", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1" };
    const laptop = { ip: "2.180.4.11", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0.0.0 Safari/537.36" };
    quote("EURUSD", 1.1, 1.1001);
    const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 2 }, phone);
    await engine.closePosition(accountId, pos.id, 0.5);
    const order = await engine.placePending(accountId, { symbol: "EURUSD", type: "buy_limit", volume: 1, price: 1.095 }, laptop);
    expect(order).not.toHaveProperty("client");
    expect(JSON.stringify(await engine.snapshot(accountId))).not.toContain(laptop.ip);
    await engine.flush();
    const [placed] = await db.select().from(tradeOrders).where(eq(tradeOrders.id, order.id));
    expect(placed).toMatchObject({ placedIp: laptop.ip, placedUserAgent: laptop.userAgent });

    const hub2 = new MarketHub({ feed: "live", feeds: [quietFeed()] });
    const fresh = new TradingEngine(hub2, db, now);
    await fresh.start();
    hub2.push({ symbol: "EURUSD", bid: 1.0949, ask: 1.095, time: clock });
    await fresh.flush();
    fresh.stop();

    const rows = await db.select().from(positions).where(eq(positions.accountId, accountId));
    expect(rows.map((r) => [r.status, r.volume, r.openIp, r.openUserAgent]).sort()).toEqual([
      ["closed", 0.5, phone.ip, phone.userAgent],
      ["open", 1, laptop.ip, laptop.userAgent],
      ["open", 1.5, phone.ip, phone.userAgent],
    ]);
  });

  it("trails a buy's stop behind the bid, never back, keeps it across a restart and closes on it", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
    const sl = async (e = engine) => (await e.snapshot(accountId)).positions.find((p) => p.id === pos.id)?.sl;

    const set = await engine.modifyPosition(accountId, pos.id, { sl: null, tp: null, trailPips: 20 });
    expect(set).toMatchObject({ sl: 1.098, trailPips: 20 });
    quote("EURUSD", 1.103, 1.1031);
    expect(await sl()).toBe(1.101);
    quote("EURUSD", 1.102, 1.1021);
    expect(await sl()).toBe(1.101);
    await engine.flush();
    expect((await db.select().from(positions).where(eq(positions.id, pos.id)))[0]).toMatchObject({ sl: 1.101, trailPips: 20 });

    engine.stop();
    const hub2 = new MarketHub({ feed: "live", feeds: [quietFeed()] });
    const fresh = new TradingEngine(hub2, db, now);
    await fresh.start();
    const fresh2 = (symbol: string, bid: number, ask: number) => hub2.push({ symbol, bid, ask, time: clock });
    fresh2("EURUSD", 1.105, 1.1051);
    expect(await sl(fresh)).toBe(1.103);
    const notices: string[] = [];
    fresh.subscribe(accountId, (e) => e.type === "notice" && notices.push(e.text));
    fresh2("EURUSD", 1.1029, 1.103);
    await fresh.flush();
    fresh.stop();
    const [closed] = await db.select().from(positions).where(eq(positions.id, pos.id));
    expect(closed).toMatchObject({ status: "closed", closeReason: "sl", closePrice: 1.1029, sl: 1.103, profitCents: 280_00 });
    expect(notices.join()).toContain("حد ضرر متحرک");
  });

  it("trails a sell's stop above the ask, lets a closer stop win, and is kept, turned off or refused as asked", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "sell", volume: 1 });
    const current = async () => (await engine.snapshot(accountId)).positions.find((p) => p.id === pos.id)!;

    await engine.modifyPosition(accountId, pos.id, { sl: 1.101, tp: null, trailPips: 15 });
    expect(await current()).toMatchObject({ sl: 1.101, trailPips: 15 });
    quote("EURUSD", 1.098, 1.0981);
    expect((await current()).sl).toBe(1.0996);

    await engine.modifyPosition(accountId, pos.id, { sl: 1.0996, tp: 1.09 });
    expect(await current()).toMatchObject({ sl: 1.0996, tp: 1.09, trailPips: 15 });

    await engine.modifyPosition(accountId, pos.id, { sl: 1.0996, tp: 1.09, trailPips: null });
    quote("EURUSD", 1.095, 1.0951);
    expect(await current()).toMatchObject({ sl: 1.0996, trailPips: null });

    await expect(engine.modifyPosition(accountId, pos.id, { sl: null, tp: null, trailPips: 0.5 })).rejects.toThrow("حداقل");
    await expect(engine.modifyPosition(accountId, pos.id, { sl: null, tp: null, trailPips: 5000 })).rejects.toThrow("حداکثر");
    expect(await current()).toMatchObject({ sl: 1.0996, trailPips: null });
  });

  it("takes profit in steps: each level closes its lots, a gap closes several, and they survive a restart", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1, sl: 1.095, tp: 1.106 });
    const set = await engine.modifyPosition(accountId, pos.id, {
      sl: 1.095,
      tp: 1.106,
      tpLevels: [
        { price: 1.102, volume: 0.3 },
        { price: 1.104, volume: 0.3 },
      ],
    });
    expect(set.tpLevels).toEqual([
      { price: 1.102, volume: 0.3 },
      { price: 1.104, volume: 0.3 },
    ]);
    const notices: string[] = [];
    engine.subscribe(accountId, (e) => e.type === "notice" && notices.push(e.text));

    quote("EURUSD", 1.102, 1.1021);
    let snap = await engine.snapshot(accountId);
    expect(snap.positions).toHaveLength(1);
    expect(snap.positions[0]).toMatchObject({ id: pos.id, volume: 0.7, tp: 1.106, sl: 1.095, tpLevels: [{ price: 1.104, volume: 0.3 }] });
    expect(notices.at(-1)).toContain("حد سود مرحله‌ای");
    await engine.modifyPosition(accountId, pos.id, { sl: 1.1, tp: 1.106 });
    expect((await engine.snapshot(accountId)).positions[0].tpLevels).toHaveLength(1);
    await expect(engine.modifyPosition(accountId, pos.id, { sl: 1.1, tp: 1.103 })).rejects.toThrow("نهایی");
    await engine.flush();
    const [open] = await db.select().from(positions).where(eq(positions.id, pos.id));
    expect(JSON.parse(open.tpLevels!)).toEqual([{ price: 1.104, volume: 0.3 }]);

    engine.stop();
    const hub2 = new MarketHub({ feed: "live", feeds: [quietFeed()] });
    const fresh = new TradingEngine(hub2, db, now);
    await fresh.start();
    expect((await fresh.snapshot(accountId)).positions[0].tpLevels).toEqual([{ price: 1.104, volume: 0.3 }]);
    hub2.push({ symbol: "EURUSD", bid: 1.107, ask: 1.1071, time: clock });
    await fresh.flush();
    expect((await fresh.snapshot(accountId)).positions).toHaveLength(0);
    fresh.stop();

    const rows = await db.select().from(positions).where(eq(positions.accountId, accountId));
    expect(rows.map((r) => [r.status, r.closeReason, r.volume, r.closePrice]).sort()).toEqual([
      ["closed", "tp", 0.3, 1.102],
      ["closed", "tp", 0.3, 1.107],
      ["closed", "tp", 0.4, 1.107],
    ]);
    const booked = rows.reduce((sum, r) => sum + (r.profitCents ?? 0) - r.commissionCents, 0);
    expect((await balanceOf(accountId)).balanceCents).toBe(100_000_00 + booked);
    expect(booked).toBe(Math.round((1.102 - 1.1001) * 30_000 * 100) + Math.round((1.107 - 1.1001) * 70_000 * 100) - 5_00);
  });

  it("closes a stepped position whole at its stop, lets a step close what a manual close left, and refuses bad steps", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    const sell = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "sell", volume: 1, sl: 1.103 });
    const levels = [
      { price: 1.098, volume: 0.4 },
      { price: 1.096, volume: 0.4 },
    ];
    await engine.modifyPosition(accountId, sell.id, { sl: 1.103, tp: null, tpLevels: levels });
    const bad = (tpLevels: { price: number; volume: number }[]) => engine.modifyPosition(accountId, sell.id, { sl: 1.103, tp: null, tpLevels });
    await expect(bad([{ price: 1.101, volume: 0.4 }])).rejects.toThrow("پایین‌تر از قیمت");
    await expect(bad([...levels].reverse())).rejects.toThrow("از مرحله قبل دورتر");
    await expect(bad([{ price: 1.098, volume: 0.6 }, { price: 1.096, volume: 0.4 }])).rejects.toThrow("کمتر از حجم پوزیشن");
    expect((await engine.snapshot(accountId)).positions[0].tpLevels).toEqual(levels);

    await engine.closePosition(accountId, sell.id, 0.7);
    quote("EURUSD", 1.0979, 1.098);
    expect((await engine.snapshot(accountId)).positions).toHaveLength(0);

    quote("EURUSD", 1.1, 1.1001);
    const buy = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1, sl: 1.098, tp: 1.106 });
    await engine.modifyPosition(accountId, buy.id, { sl: 1.098, tp: 1.106, tpLevels: [{ price: 1.102, volume: 0.5 }] });
    await engine.modifyPosition(accountId, buy.id, { sl: 1.098, tp: 1.106, tpLevels: null });
    expect((await engine.snapshot(accountId)).positions[0].tpLevels).toEqual([]);
    await engine.modifyPosition(accountId, buy.id, { sl: 1.098, tp: 1.106, tpLevels: [{ price: 1.102, volume: 0.5 }] });
    quote("EURUSD", 1.0979, 1.098);
    await engine.flush();
    const [closed] = await db.select().from(positions).where(eq(positions.id, buy.id));
    expect(closed).toMatchObject({ status: "closed", closeReason: "sl", volume: 1, closePrice: 1.0979 });
  });

  it("fills a buy limit when the ask reaches it and refuses orders without margin", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    await expect(engine.placePending(accountId, { symbol: "EURUSD", type: "buy_limit", volume: 1, price: 1.102 })).rejects.toThrow("پایین‌تر");
    const order = await engine.placePending(accountId, { symbol: "EURUSD", type: "buy_limit", volume: 1, price: 1.095, sl: 1.09 });
    quote("EURUSD", 1.0951, 1.0952);
    expect((await engine.snapshot(accountId)).orders).toHaveLength(1);
    quote("EURUSD", 1.0949, 1.095);
    const snap = await engine.snapshot(accountId);
    expect(snap.orders).toHaveLength(0);
    expect(snap.positions[0]).toMatchObject({ side: "buy", openPrice: 1.095, sl: 1.09 });
    await engine.flush();
    const [row] = await db.select().from(tradeOrders).where(eq(tradeOrders.id, order.id));
    expect(row.status).toBe("filled");

    quote("XAUUSD", 2650, 2650.3);
    await expect(engine.placeMarket(accountId, { symbol: "XAUUSD", side: "buy", volume: 20 })).rejects.toThrow("مارجین");
  });

  it("refuses to trade on a stale price or a closed market", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    clock += 10 * 60_000;
    await expect(engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow("به‌روز نیست");
    clock = Date.UTC(2026, 9, 10, 12);
    quote("EURUSD", 1.1, 1.1001);
    await expect(engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow("بسته");
  });

  it("fails the account at the daily loss floor, closing everything and cancelling orders", async () => {
    const { accountId } = await activeAccount({ floatingRiskEnabled: false });
    engine.subscribe(accountId, (e) => events.push(e));
    quote("EURUSD", 1.1, 1.1001);
    await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 10 });
    await engine.placePending(accountId, { symbol: "EURUSD", type: "sell_stop", volume: 1, price: 1.05 });
    quote("EURUSD", 1.097, 1.0971);
    expect((await engine.snapshot(accountId)).status).toBe("active");
    quote("EURUSD", 1.0951, 1.0952);
    const snap = await engine.snapshot(accountId);
    expect(snap.status).toBe("failed");
    expect(snap.positions).toHaveLength(0);
    expect(snap.orders).toHaveLength(0);
    expect(snap.statusNote).toContain("روزانه");
    await engine.flush();
    const acc = await balanceOf(accountId);
    expect(acc.status).toBe("failed");
    expect(acc.balanceCents).toBe(100_000_00 - 5_000_00 - 50_00);
    const [pos] = await db.select().from(positions).where(eq(positions.accountId, accountId));
    expect(pos.closeReason).toBe("breach");
    expect(events.some((e) => e.type === "notice" && e.level === "error")).toBe(true);
    await expect(engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow("ناموفق");
  });

  it("gives each day 5% of the previous day's closing balance, not of the starting balance", async () => {
    const { accountId } = await activeAccount({ floatingRiskEnabled: false });
    quote("EURUSD", 1.1, 1.1001);
    const win = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 10 });
    quote("EURUSD", 1.1016, 1.1017);
    await engine.closePosition(accountId, win.id);
    expect((await engine.snapshot(accountId)).balanceCents).toBe(101_450_00);

    clock = Date.UTC(2026, 9, 8, 10, 0);
    quote("EURUSD", 1.1016, 1.1017);
    await (engine as unknown as { sync: () => Promise<void> }).sync();
    let snap = await engine.snapshot(accountId);
    expect(snap.dayStartCents).toBe(101_450_00);
    expect(snap.floors).toEqual({ daily: 96_377_50, total: 90_000_00 });
    await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 10 });
    quote("EURUSD", 1.09672, 1.09682);
    snap = await engine.snapshot(accountId);
    expect(snap.equityCents).toBe(96_420_00);
    expect(snap.status).toBe("active");
    quote("EURUSD", 1.0966, 1.0967);
    snap = await engine.snapshot(accountId);
    expect(snap.status).toBe("failed");
    expect(snap.statusNote).toContain("روزانه");
    expect(snap.statusNote).toContain("حد مجاز ۹۶٬۳۷۷٫۵ دلار");
  });

  it("closes everything at a 2% daily profit, takes off the excess and stops trading until the next day", async () => {
    const { accountId } = await activeAccount();
    const notices: string[] = [];
    engine.subscribe(accountId, (e) => e.type === "notice" && notices.push(e.text));
    quote("EURUSD", 1.1, 1.1001);
    const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 10 });
    const order = await engine.placePending(accountId, { symbol: "EURUSD", type: "buy_limit", volume: 1, price: 1.09 });
    let snap = await engine.snapshot(accountId);
    expect(snap.profitCapCents).toBe(102_000_00);

    quote("EURUSD", 1.102, 1.1021);
    expect((await engine.snapshot(accountId)).positions).toHaveLength(1);
    quote("EURUSD", 1.1023, 1.1024);
    snap = await engine.snapshot(accountId);
    expect(snap.positions).toHaveLength(0);
    expect(snap.orders).toHaveLength(0);
    expect(snap.balanceCents).toBe(102_000_00);
    expect(snap.capReachedToday).toBe(true);
    expect(notices.join()).toContain("سقف سود روزانه");
    await expect(engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow("سقف سود روزانه");
    await engine.flush();

    const [closed] = await db.select().from(positions).where(eq(positions.id, pos.id));
    expect(closed).toMatchObject({ status: "closed", closeReason: "profit_cap", closePrice: 1.1023, profitCents: 2_200_00 });
    const [cancelled] = await db.select().from(tradeOrders).where(eq(tradeOrders.id, order.id));
    expect(cancelled.status).toBe("cancelled");
    const adjustments = await db.select().from(balanceAdjustments).where(eq(balanceAdjustments.accountId, accountId));
    expect(adjustments.map((a) => a.amountCents)).toEqual([-150_00]);
    expect((await balanceOf(accountId)).balanceCents).toBe(102_000_00);

    engine.stop();
    const hub2 = new MarketHub({ feed: "live", feeds: [quietFeed()] });
    const fresh = new TradingEngine(hub2, db, now);
    hub2.push({ symbol: "EURUSD", bid: 1.1023, ask: 1.1024, time: clock });
    await expect(fresh.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow("سقف سود روزانه");
    clock = Date.UTC(2026, 9, 8, 10, 0);
    hub2.push({ symbol: "EURUSD", bid: 1.1023, ask: 1.1024, time: clock });
    await (fresh as unknown as { sync: () => Promise<void> }).sync();
    expect((await fresh.snapshot(accountId)).profitCapCents).toBe(104_040_00);
    await expect(fresh.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).resolves.toMatchObject({ symbol: "EURUSD" });
    await fresh.flush();
    fresh.stop();
  });

  it("marks the target once profit and minimum trading days are both reached", async () => {
    const { accountId } = await activeAccount({ phase1Target: 3 });
    quote("EURUSD", 1.1, 1.1001);
    let p = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 10 });
    quote("EURUSD", 1.1023, 1.1024);
    expect(await engine.snapshot(accountId)).toMatchObject({ balanceCents: 102_000_00, targetReachedAt: null });

    clock += 24 * 3_600_000;
    quote("EURUSD", 1.1023, 1.1024);
    p = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 10 });
    quote("EURUSD", 1.1035, 1.1036);
    await engine.closePosition(accountId, p.id);
    const snap = await engine.snapshot(accountId);
    expect(snap.tradingDays).toBe(2);
    expect(snap.targetReachedAt).toBe(clock);
    expect(snap.dayStartCents).toBe(102_000_00);
  });

  it("closes open positions when the admin fails the account, and picks up a payout reset", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
    await engine.flush();
    await db.update(tradingAccounts).set({ status: "failed", statusNote: "کپی‌ترید" }).where(eq(tradingAccounts.id, accountId));
    await engine.sync();
    const snap = await engine.snapshot(accountId);
    expect(snap.status).toBe("failed");
    expect(snap.positions).toHaveLength(0);
    await engine.flush();
    const [pos] = await db.select().from(positions).where(and(eq(positions.accountId, accountId)));
    expect(pos.closeReason).toBe("admin");

    const { accountId: other } = await activeAccount();
    await engine.snapshot(other);
    await db.update(tradingAccounts).set({ balanceCents: 123_456_00 }).where(eq(tradingAccounts.id, other));
    await engine.sync();
    expect((await engine.snapshot(other)).balanceCents).toBe(123_456_00);
  });

  it("counts the loss but not the profit of a trade closed within 30 seconds of opening", async () => {
    const { accountId } = await activeAccount();
    const notices: string[] = [];
    engine.subscribe(accountId, (e) => e.type === "notice" && notices.push(e.text));
    const tick = (bid: number, ask: number, secs: number) => {
      clock += secs * 1000;
      hub.push({ symbol: "EURUSD", bid, ask, time: clock });
    };
    quote("EURUSD", 1.1, 1.1001);

    const quick = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
    tick(1.105, 1.1051, 20);
    const closed = await engine.closePosition(accountId, quick.id);
    expect(closed).toMatchObject({ profitCents: 0, voidedProfitCents: 490_00, commissionCents: 5_00 });
    expect(notices.at(-1)).toContain("محاسبه نشد");
    expect((await engine.snapshot(accountId)).balanceCents).toBe(100_000_00 - 5_00);

    const loser = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "sell", volume: 1 });
    tick(1.106, 1.1061, 5);
    expect(await engine.closePosition(accountId, loser.id)).toMatchObject({ profitCents: -110_00, voidedProfitCents: 0 });

    const target = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1, tp: 1.108 });
    const split = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 2 });
    tick(1.108, 1.1081, 29);
    expect(await engine.closePosition(accountId, split.id, 1)).toMatchObject({ profitCents: 0, voidedProfitCents: 190_00 });
    tick(1.108, 1.1081, 1);
    expect(await engine.closePosition(accountId, split.id)).toMatchObject({ profitCents: 190_00, voidedProfitCents: 0 });
    await engine.flush();
    const rows = await db.select().from(positions).where(eq(positions.accountId, accountId));
    const byId = (id: string) => rows.find((r) => r.id === id)!;
    expect(byId(quick.id)).toMatchObject({ profitCents: 0, voidedProfitCents: 490_00 });
    expect(byId(loser.id)).toMatchObject({ profitCents: -110_00, voidedProfitCents: null });
    expect(byId(target.id)).toMatchObject({ closeReason: "tp", profitCents: 0, voidedProfitCents: 190_00 });
    expect(byId(split.id)).toMatchObject({ volume: 1, profitCents: 190_00, voidedProfitCents: null });
    expect((await balanceOf(accountId)).balanceCents).toBe(100_000_00 - 110_00 + 190_00 - 25_00);
  });

  it("closes every open position when their loss reaches the floating risk, a % of the last balance", async () => {
    const { accountId } = await activeAccount();
    const notices: string[] = [];
    engine.subscribe(accountId, (e) => e.type === "notice" && notices.push(e.text));
    quote("EURUSD", 1.1, 1.1001);
    const a = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 5 });
    const b = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 5 });
    const pending = await engine.placePending(accountId, { symbol: "EURUSD", type: "buy_limit", volume: 1, price: 1.05 });
    expect((await engine.snapshot(accountId)).floatingRisk).toEqual({ pct: 2, limitCents: 2_000_00, action: "close" });
    quote("EURUSD", 1.0982, 1.0983);
    expect((await engine.snapshot(accountId)).positions).toHaveLength(2);
    quote("EURUSD", 1.0981, 1.0982);
    const snap = await engine.snapshot(accountId);
    expect(snap).toMatchObject({ status: "active", positions: [] });
    expect(snap.orders.map((o) => o.id)).toEqual([pending.id]);
    expect(notices.at(-1)).toContain("ریسک شناور");
    await engine.flush();
    const rows = await db.select().from(positions).where(eq(positions.accountId, accountId));
    expect(rows.filter((r) => r.id === a.id || r.id === b.id).map((r) => r.closeReason)).toEqual(["floating_risk", "floating_risk"]);
    const after = (await balanceOf(accountId)).balanceCents!;
    expect(after).toBe(100_000_00 - 2_000_00 - 50_00);
    quote("EURUSD", 1.1, 1.1001);
    await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
    expect((await engine.snapshot(accountId)).floatingRisk?.limitCents).toBe(Math.round(after * 0.02));
  });

  it("follows its challenge's floating risk as the admin changes it: on or off, its %, stages, and failing the account", async () => {
    const { accountId } = await activeAccount({ floatingRiskPhases: "funded" });
    const other = await activeAccount();
    expect((await engine.snapshot(accountId)).floatingRisk).toBeNull();
    expect((await engine.snapshot(other.accountId)).floatingRisk).toMatchObject({ pct: 2 });
    await setPlanRisk(accountId, { floatingRiskEnabled: false, floatingRiskPhases: "phase1,phase2,funded" });
    expect((await engine.snapshot(accountId)).floatingRisk).toBeNull();
    await setPlanRisk(accountId, { floatingRiskEnabled: true, floatingRiskPct: 1, floatingRiskAction: "fail" });
    expect((await engine.snapshot(other.accountId)).floatingRisk).toMatchObject({ pct: 2, action: "close" });
    expect((await engine.snapshot(accountId)).floatingRisk).toEqual({ pct: 1, limitCents: 1_000_00, action: "fail" });
    quote("EURUSD", 1.1, 1.1001);
    await engine.placeMarket(accountId, { symbol: "EURUSD", side: "sell", volume: 10 });
    quote("EURUSD", 1.1008, 1.1009);
    expect((await engine.snapshot(accountId)).status).toBe("active");
    quote("EURUSD", 1.1015, 1.1016);
    const snap = await engine.snapshot(accountId);
    expect(snap).toMatchObject({ status: "failed", positions: [] });
    expect(snap.statusNote).toContain("عبور از حد ریسک شناور");
  });

  it("follows its challenge's daily profit cap: its %, and none where it is off", async () => {
    const { accountId } = await activeAccount({ profitCapPct: 1, floatingRiskEnabled: false });
    let snap = await engine.snapshot(accountId);
    expect(snap).toMatchObject({ profitCapPct: 1, profitCapCents: 101_000_00 });
    quote("EURUSD", 1.1, 1.1001);
    await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 10 });
    quote("EURUSD", 1.1012, 1.1013);
    snap = await engine.snapshot(accountId);
    expect(snap).toMatchObject({ positions: [], capReachedToday: true, balanceCents: 101_000_00 });
    await expect(engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow("۱٪");
    await setPlanRisk(accountId, { profitCapEnabled: false });
    snap = await engine.snapshot(accountId);
    expect(snap).toMatchObject({ profitCapPct: null, profitCapCents: null, capReachedToday: false });
    await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 10 });
    quote("EURUSD", 1.106, 1.1061);
    expect((await engine.snapshot(accountId)).positions).toHaveLength(1);
  });

  it("restores open positions and orders after a restart", async () => {
    const { accountId } = await activeAccount();
    quote("EURUSD", 1.1, 1.1001);
    const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "sell", volume: 1, tp: 1.09 });
    await engine.flush();
    const fresh = new TradingEngine(hub, db, now);
    await fresh.start();
    const snap = await fresh.snapshot(accountId);
    expect(snap.positions.map((p) => p.id)).toEqual([pos.id]);
    fresh.stop();
  });

  describe("high-impact news", () => {
    const NEWS_AT = Date.UTC(2026, 9, 8, 12, 30);
    const MIN = 60_000;
    const priceAt = (t: number, symbol: string, bid: number, ask: number) => {
      clock = t;
      hub.push({ symbol, bid, ask, time: t } satisfies Quote);
    };
    let newsId: string;
    beforeEach(async () => {
      await db.delete(newsEvents);
      const [row] = await db.insert(newsEvents).values({ at: new Date(NEWS_AT), currency: "USD", title: "Initial Jobless Claims" }).returning();
      newsId = row.id;
    });

    it("closes the news currency's positions 2 minutes before, holds its orders and refuses trades until 2 minutes after", async () => {
      const { accountId } = await activeAccount({ newsPhases: "phase1,phase2" });
      priceAt(NEWS_AT - 30 * MIN, "EURUSD", 1.1, 1.1001);
      priceAt(NEWS_AT - 30 * MIN, "GBPJPY", 190, 190.02);
      priceAt(NEWS_AT - 30 * MIN, "USDJPY", 150, 150.01);
      await engine.sync();
      const eur = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
      const gbpjpy = await engine.placeMarket(accountId, { symbol: "GBPJPY", side: "sell", volume: 1 });
      const limit = await engine.placePending(accountId, { symbol: "USDJPY", type: "buy_limit", volume: 1, price: 149.5 });
      expect((await engine.snapshot(accountId)).news).toEqual([{ id: newsId, at: NEWS_AT, currency: "USD", title: "Initial Jobless Claims" }]);

      priceAt(NEWS_AT - 2 * MIN - 1000, "EURUSD", 1.101, 1.1011);
      expect((await engine.snapshot(accountId)).positions.map((p) => p.id)).toContain(eur.id);
      priceAt(NEWS_AT - 2 * MIN, "EURUSD", 1.102, 1.1021);
      let snap = await engine.snapshot(accountId);
      expect(snap.positions.map((p) => p.id)).toEqual([gbpjpy.id]);
      await engine.flush();
      const [closed] = await db.select().from(positions).where(eq(positions.id, eur.id));
      expect(closed).toMatchObject({ status: "closed", closeReason: "news", closePrice: 1.102 });

      await expect(engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow("معامله روی EURUSD");
      priceAt(NEWS_AT, "XAUUSD", 2650, 2650.3);
      await expect(engine.placePending(accountId, { symbol: "XAUUSD", type: "buy_limit", volume: 1, price: 2600 })).rejects.toThrow("۱۶:۰۲");
      priceAt(NEWS_AT, "GBPJPY", 190, 190.02);
      await engine.placeMarket(accountId, { symbol: "GBPJPY", side: "buy", volume: 1 });
      priceAt(NEWS_AT + MIN, "USDJPY", 149.4, 149.41);
      snap = await engine.snapshot(accountId);
      expect(snap.orders.map((o) => o.id)).toEqual([limit.id]);

      priceAt(NEWS_AT + 2 * MIN, "USDJPY", 149.4, 149.41);
      snap = await engine.snapshot(accountId);
      expect(snap.orders).toHaveLength(0);
      priceAt(NEWS_AT + 2 * MIN, "EURUSD", 1.103, 1.1031);
      await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
      expect((await engine.snapshot(accountId)).news).toEqual([]);
    });

    it("closes them at the next sync when no price comes, and keeps a profit made in under 30 seconds", async () => {
      const { accountId } = await activeAccount({ newsPhases: "phase1" });
      priceAt(NEWS_AT - 2 * MIN - 20_000, "EURUSD", 1.1, 1.1001);
      await engine.sync();
      const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
      priceAt(NEWS_AT - 2 * MIN - 10_000, "EURUSD", 1.1011, 1.1012);
      clock = NEWS_AT - 2 * MIN + 5_000;
      await engine.sync();
      await engine.flush();
      const [closed] = await db.select().from(positions).where(eq(positions.id, pos.id));
      expect(closed).toMatchObject({ status: "closed", closeReason: "news", profitCents: 100_00, voidedProfitCents: null });
    });

    it("leaves stages where news trading is allowed alone, and follows the admin's change", async () => {
      const { accountId } = await activeAccount({ newsPhases: "funded" });
      priceAt(NEWS_AT - 10 * MIN, "EURUSD", 1.1, 1.1001);
      await engine.sync();
      const pos = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
      expect((await engine.snapshot(accountId)).news).toBeNull();
      priceAt(NEWS_AT - MIN, "EURUSD", 1.1, 1.1001);
      expect((await engine.snapshot(accountId)).positions.map((p) => p.id)).toEqual([pos.id]);
      await engine.placeMarket(accountId, { symbol: "EURUSD", side: "sell", volume: 1 });

      await setPlanRisk(accountId, { newsPhases: "phase1,phase2,funded" });
      expect((await engine.snapshot(accountId)).positions).toHaveLength(0);
      await expect(engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow("خبر مهم");
    });

    it("picks up news the admin adds while it runs", async () => {
      const { accountId } = await activeAccount({ newsPhases: "phase1" });
      priceAt(NEWS_AT - 10 * MIN, "USDJPY", 150, 150.01);
      priceAt(NEWS_AT - 10 * MIN, "EURJPY", 162, 162.02);
      await engine.sync();
      await engine.placeMarket(accountId, { symbol: "EURJPY", side: "buy", volume: 1 });
      await db.insert(newsEvents).values({ at: new Date(NEWS_AT + 5 * MIN), currency: "JPY", title: "BoJ" });
      clock += 15_000;
      await engine.sync();
      expect((await engine.snapshot(accountId)).news?.map((e) => e.currency)).toEqual(["USD", "JPY"]);
      priceAt(NEWS_AT + 3 * MIN, "EURJPY", 162.1, 162.12);
      expect((await engine.snapshot(accountId)).positions).toHaveLength(0);
    });
  });
});
