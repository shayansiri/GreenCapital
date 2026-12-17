import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, instrumentSettings, plans, positions, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { assignCredentials } from "@/server/services/accounts";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine } from "@/server/trading/engine";
import { TradingSettings, maxAskMarkup } from "@/server/trading/settings";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";

const clock = Date.UTC(2026, 9, 7, 10, 0);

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
async function makeAdmin() {
  seq++;
  const [admin] = await db.insert(users).values({ name: `a${seq}`, email: `a${seq}@settings.test`, passwordHash: "x", role: "admin" }).returning();
  return admin.id;
}

async function activeAccount() {
  seq++;
  const adminId = await makeAdmin();
  const [user] = await db.insert(users).values({ name: `t${seq}`, email: `t${seq}@settings.test`, passwordHash: "x" }).returning();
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
    })
    .returning();
  const { account } = await purchaseChallenge(db, { userId: user.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
  await assignCredentials(db, { accountId: account.id, adminId, login: `8${String(seq).padStart(7, "0")}`, password: "pw-1234", server: "GreenCapital-Live" });
  return { accountId: account.id, adminId };
}

async function platform() {
  const hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
  const settings = new TradingSettings();
  settings.onMarkup((symbol, pips) => hub.setAskMarkup(symbol, pips));
  const engine = new TradingEngine(hub, db, () => clock, settings);
  hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
  await settings.load(db);
  const quote = (symbol: string, bid: number, ask: number) => hub.push({ symbol, bid, ask, time: clock });
  return { hub, settings, engine, quote };
}

const keep = { commissionPerLot: null, askMarkupPips: 0 };

beforeEach(async () => {
  await db.delete(instrumentSettings);
});

describe("trading settings", () => {
  it("saves only what changed, records who changed it and survives a restart", async () => {
    const adminId = await makeAdmin();
    const settings = new TradingSettings();
    expect(settings.commissionPerLot("EURUSD")).toBe(5);

    const changed = await settings.save(db, adminId, [
      { symbol: "EURUSD", commissionPerLot: 7, askMarkupPips: 0.53 },
      { symbol: "GBPUSD", ...keep },
      { symbol: "XAUUSD", commissionPerLot: 5, askMarkupPips: 0 },
    ]);
    expect(changed).toEqual(["EURUSD"]);
    expect(settings.commissionPerLot("EURUSD")).toBe(7);
    expect(settings.askMarkupPips("EURUSD")).toBe(0.5);
    expect(await db.select().from(instrumentSettings)).toMatchObject([{ symbol: "EURUSD", commissionPerLot: 7, askMarkupPips: 0.5, updatedBy: adminId }]);
    const [log] = await db.select().from(activity).where(eq(activity.action, "trading_settings_updated"));
    expect(log).toMatchObject({ actorId: adminId, entityId: "EURUSD" });
    expect(log.summary).toContain("EURUSD");

    expect(await settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: 7, askMarkupPips: 0.5 }])).toEqual([]);

    const restarted = new TradingSettings();
    await restarted.load(db);
    expect(restarted.commissionPerLot("EURUSD")).toBe(7);
    expect(restarted.askMarkupPips("EURUSD")).toBe(0.5);
    expect(restarted.commissions()).toMatchObject({ EURUSD: 7, GBPUSD: 5, US30: 0 });

    await restarted.save(db, adminId, [{ symbol: "EURUSD", ...keep }]);
    expect(restarted.commissionPerLot("EURUSD")).toBe(5);
    expect(restarted.list().find((s) => s.symbol === "EURUSD")).toMatchObject({ commissionPerLot: null, defaultCommission: 5, askMarkupPips: 0, unit: "pip" });
  });

  it("refuses unknown symbols and values out of range, saving none of the batch", async () => {
    const adminId = await makeAdmin();
    const settings = new TradingSettings();
    const tooMuch = maxAskMarkup(INSTRUMENT_MAP.EURUSD) + 1;
    await expect(settings.save(db, adminId, [{ symbol: "NOPE", ...keep }])).rejects.toThrow("معتبر نیست");
    await expect(settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: -1, askMarkupPips: 0 }])).rejects.toThrow("کمیسیون");
    await expect(settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: Number.NaN, askMarkupPips: 0 }])).rejects.toThrow("کمیسیون");
    await expect(
      settings.save(db, adminId, [
        { symbol: "GBPUSD", commissionPerLot: 9, askMarkupPips: 0 },
        { symbol: "EURUSD", commissionPerLot: null, askMarkupPips: tooMuch },
      ]),
    ).rejects.toThrow("تغییر Ask");
    await expect(settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: null, askMarkupPips: -tooMuch }])).rejects.toThrow("تغییر Ask");
    expect(await db.select().from(instrumentSettings)).toEqual([]);
    expect(settings.commissionPerLot("GBPUSD")).toBe(5);
  });

  it("adds the ask markup to live prices at once, leaving the bid and the candles alone", async () => {
    const adminId = await makeAdmin();
    const { hub, settings, quote } = await platform();
    const seen: Quote[] = [];
    hub.onQuoteListener((q) => seen.push(q));
    quote("EURUSD", 1.1, 1.10008);

    await settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: null, askMarkupPips: 1.5 }]);
    expect(hub.quote("EURUSD")).toMatchObject({ bid: 1.1, ask: 1.10023 });
    expect(seen.at(-1)).toMatchObject({ bid: 1.1, ask: 1.10023 });

    quote("EURUSD", 1.1002, 1.10028);
    expect(hub.quote("EURUSD")).toMatchObject({ bid: 1.1002, ask: 1.10043 });
    expect(hub.lastMinute("EURUSD")).toMatchObject({ high: 1.1002, close: 1.1002 });

    await settings.save(db, adminId, [{ symbol: "US30", commissionPerLot: null, askMarkupPips: 2 }]);
    quote("US30", 42000, 42001.5);
    expect(hub.quote("US30")?.ask).toBe(42003.5);

    const later = await platform();
    later.quote("EURUSD", 1.1, 1.10008);
    expect(later.hub.quote("EURUSD")?.ask).toBe(1.10023);

    await settings.save(db, adminId, [{ symbol: "EURUSD", ...keep }]);
    expect(hub.quote("EURUSD")?.ask).toBe(1.10028);

    await settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: null, askMarkupPips: -0.5 }]);
    expect(hub.quote("EURUSD")).toMatchObject({ bid: 1.1002, ask: 1.10023 });
    await settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: null, askMarkupPips: -3 }]);
    expect(hub.quote("EURUSD")).toMatchObject({ bid: 1.1002, ask: 1.1002 });
    hub.stop();
    later.hub.stop();
  });

  it("buys at the marked-up ask and charges each position the commission in force when it opened", async () => {
    const { accountId, adminId } = await activeAccount();
    const { settings, engine, quote } = await platform();
    quote("EURUSD", 1.1, 1.1001);

    const first = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 1 });
    expect(first.openPrice).toBe(1.1001);
    await settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: 12, askMarkupPips: 2 }]);
    const second = await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 2 });
    expect(second.openPrice).toBe(1.1003);

    const snap = await engine.snapshot(accountId);
    expect(Object.fromEntries(snap.positions.map((p) => [p.id, p.commissionCents]))).toEqual({ [first.id]: 5_00, [second.id]: 24_00 });
    await engine.flush();
    expect((await db.select().from(positions).where(eq(positions.id, first.id)))[0].commissionPerLot).toBe(5);

    await settings.save(db, adminId, [{ symbol: "EURUSD", commissionPerLot: 3, askMarkupPips: 2 }]);
    const restarted = await platform();
    restarted.quote("EURUSD", 1.1, 1.1001);
    const a = await restarted.engine.closePosition(accountId, first.id);
    const b = await restarted.engine.closePosition(accountId, second.id, 0.5);
    expect(a.commissionCents).toBe(5_00);
    expect(b.commissionCents).toBe(6_00);
    const rest = (await restarted.engine.snapshot(accountId)).positions.find((p) => p.id === second.id);
    expect(rest?.commissionCents).toBe(18_00);
  });
});
