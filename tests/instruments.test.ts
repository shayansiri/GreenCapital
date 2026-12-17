import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { plans, positions, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { assignCredentials } from "@/server/services/accounts";
import { ALL_INSTRUMENTS, CONVERSION_SYMBOLS, INSTRUMENTS, INSTRUMENT_MAP, TRADED_GROUPS, conversionPairs } from "@/lib/trading/instruments";
import { profitUsd, type Quote } from "@/lib/trading/math";
import { mapStreamdataSymbols } from "@/server/trading/feeds/streamdata";
import type { SymbolRow } from "@/server/trading/feeds/streamdata-api";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine } from "@/server/trading/engine";

const PLAN = `OANDA_AUDCAD OANDA_AUDCHF OANDA_AUDNZD OANDA_CADCHF OANDA_CADJPY OANDA_CHFJPY OANDA_EURCAD OANDA_EURNZD
OANDA_EURZAR OANDA_GBPAUD OANDA_GBPCAD OANDA_GBPNZD OANDA_NZDCAD OANDA_NZDCHF OANDA_NZDJPY OANDA_SUGARUSD
OANDA_USDCNH OANDA_USDSGD OANDA_USDTRY OANDA_WHEATUSD OANDA_XAUEUR OANDA_XAUXAG OANDA_XCUUSD OANDA_XPTUSD
OANDA_EURUSD OANDA_GBPUSD OANDA_USDJPY OANDA_USDCHF OANDA_USDCAD OANDA_AUDUSD OANDA_NZDUSD OANDA_EURGBP
OANDA_EURJPY OANDA_GBPJPY OANDA_AUDJPY OANDA_EURAUD OANDA_EURCHF OANDA_GBPCHF OANDA_XAUUSD OANDA_XAGUSD
OANDA_US30USD OANDA_NAS100USD OANDA_SPX500USD`.split(/\s+/);

const row = (symbol: string): SymbolRow => ({ symbol, market: "fx", live: { timeframes: ["1m"], ws: true, rest: true }, history: null });

describe("the tradable symbols", () => {
  it("are the StreamData plan's symbols plus oil, with no crypto and no other index", () => {
    const map = mapStreamdataSymbols(PLAN.map(row));
    expect(map.size).toBe(PLAN.length);
    expect(Object.fromEntries([...map].filter(([id]) => ["US30", "NAS100", "SPX500", "XCUUSD", "SUGARUSD"].includes(id)).map(([id, r]) => [id, r.symbol]))).toEqual({
      US30: "OANDA_US30USD",
      NAS100: "OANDA_NAS100USD",
      SPX500: "OANDA_SPX500USD",
      XCUUSD: "OANDA_XCUUSD",
      SUGARUSD: "OANDA_SUGARUSD",
    });
    expect(INSTRUMENTS.map((i) => i.id).filter((id) => !map.has(id))).toEqual(["USOIL", "UKOIL"]);
    expect(INSTRUMENTS.some((i) => i.group === "crypto" || ["GER40", "UK100", "JPN225"].includes(i.id))).toBe(false);
    expect(TRADED_GROUPS).toEqual(["forex", "metal", "energy", "index"]);
    expect(new Set(INSTRUMENTS.map((i) => i.id)).size).toBe(INSTRUMENTS.length);
  });

  it("keeps the retired ones known, so open trades on them can still be priced and closed", () => {
    for (const id of ["BTCUSD", "ETHUSD", "GER40", "UK100", "JPN225"]) expect(INSTRUMENT_MAP[id]).toMatchObject({ retired: true });
    expect(ALL_INSTRUMENTS.length).toBe(INSTRUMENTS.length + 11);
  });

  it("turns every quote currency into dollars, crosses included", () => {
    for (const inst of INSTRUMENTS) {
      if (inst.quote === "USD") continue;
      const pairs = conversionPairs(inst);
      expect(pairs.length, inst.id).toBeGreaterThan(0);
      for (const p of pairs) expect(INSTRUMENT_MAP[p], `${inst.id} via ${p}`).toBeTruthy();
    }
    expect(conversionPairs(INSTRUMENT_MAP.EURZAR)).toEqual(["EURZAR", "EURUSD"]);
    expect(conversionPairs(INSTRUMENT_MAP.XAUXAG)).toEqual(["XAGUSD"]);
    expect(conversionPairs(INSTRUMENT_MAP.USDTRY)).toEqual(["USDTRY"]);
    expect(CONVERSION_SYMBOLS).toEqual(expect.arrayContaining(["EURUSD", "EURZAR", "XAGUSD", "USDCNH", "USDSGD", "USDTRY", "USDCAD"]));

    const q = (symbol: string, mid: number): Quote => ({ symbol, bid: mid, ask: mid, time: 0 });
    const book: Record<string, Quote> = { EURUSD: q("EURUSD", 1.1), EURZAR: q("EURZAR", 20), XAGUSD: q("XAGUSD", 30), USDTRY: q("USDTRY", 34) };
    const lookup = (s: string) => book[s];
    expect(profitUsd(INSTRUMENT_MAP.EURZAR, "buy", 1, 20, 20.1, lookup)).toBeCloseTo(550, 6);
    expect(profitUsd(INSTRUMENT_MAP.XAUXAG, "buy", 1, 85, 86, lookup)).toBeCloseTo(3_000, 6);
    expect(profitUsd(INSTRUMENT_MAP.USDTRY, "buy", 1, 34, 35, lookup)).toBeCloseTo(100_000 / 34, 6);
    expect(profitUsd(INSTRUMENT_MAP.EURZAR, "buy", 1, 20, 20.1, (s) => (s === "EURUSD" ? book.EURUSD : undefined))).toBeNull();
  });
});

describe("trading a retired symbol", () => {
  const clock = Date.UTC(2026, 9, 7, 10);
  const quiet: Feed = {
    id: "dukascopy",
    live: true,
    supports: () => true,
    setSymbols: () => {},
    onQuote: () => {},
    history: async () => [],
    status: () => ({ id: "dukascopy", connected: true, lastTickAt: null, error: null }),
    stop: () => {},
  };

  it("refuses new trades on it but closes the one already open", async () => {
    const [user] = await db.insert(users).values({ name: "r1", email: "r1@retired.test", passwordHash: "x" }).returning();
    const [admin] = await db.insert(users).values({ name: "ra", email: "ra@retired.test", passwordHash: "x", role: "admin" }).returning();
    const [plan] = await db
      .insert(plans)
      .values({ name: "چالش", accountSize: 10_000, priceCents: 8_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 })
      .returning();
    const { account } = await purchaseChallenge(db, { userId: user.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
    await assignCredentials(db, { accountId: account.id, adminId: admin.id, login: "87000001", password: "pw-1234", server: "GreenCapital-Live" });
    const [old] = await db
      .insert(positions)
      .values({ accountId: account.id, symbol: "BTCUSD", side: "buy", volume: 0.1, openPrice: 65_000, openTime: new Date(clock - 3_600_000), commissionPerLot: 0 })
      .returning();

    const hub = new MarketHub({ feed: "live", feeds: [quiet] });
    const engine = new TradingEngine(hub, db, () => clock);
    hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
    hub.push({ symbol: "BTCUSD", bid: 66_000, ask: 66_010, time: clock });
    hub.push({ symbol: "EURUSD", bid: 1.1, ask: 1.1001, time: clock });

    await expect(engine.placeMarket(account.id, { symbol: "BTCUSD", side: "buy", volume: 0.1 })).rejects.toThrow(/دیگر قابل معامله نیست/);
    await expect(engine.placePending(account.id, { symbol: "BTCUSD", type: "buy_limit", volume: 0.1, price: 60_000 })).rejects.toThrow(/دیگر قابل معامله نیست/);
    const snap = await engine.snapshot(account.id);
    expect(snap.positions.map((p) => p.symbol)).toEqual(["BTCUSD"]);
    await engine.closePosition(account.id, old.id);
    await engine.flush();
    const [closed] = await db.select().from(positions).where(eq(positions.id, old.id));
    expect(closed).toMatchObject({ status: "closed", closePrice: 66_000 });
    await expect(engine.placeMarket(account.id, { symbol: "EURUSD", side: "buy", volume: 0.1 })).resolves.toBeTruthy();
    engine.stop();
  });
});
