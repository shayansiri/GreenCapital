import { describe, expect, it } from "vitest";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import {
  breachOf,
  checkPendingPrice,
  checkStops,
  checkTpLevels,
  checkTrail,
  checkVolume,
  draggedOutField,
  isShortTrade,
  lossFloors,
  marginUsd,
  pendingTriggered,
  profitUsd,
  shareOfLots,
  stopHit,
  tpReached,
  trailedStop,
  type Quote,
} from "@/lib/trading/math";
import { aggregate, bucketStart, mergeBar, type Bar } from "@/lib/trading/candles";

const q = (symbol: string, bid: number, ask: number): Quote => ({ symbol, bid, ask, time: 0 });
const book: Record<string, Quote> = {
  EURUSD: q("EURUSD", 1.1, 1.10008),
  USDJPY: q("USDJPY", 150, 150.01),
  GBPUSD: q("GBPUSD", 1.25, 1.25012),
};
const lookup = (s: string) => book[s];

describe("profit and margin", () => {
  it("pays $10 per pip on one lot of EURUSD", () => {
    expect(profitUsd(INSTRUMENT_MAP.EURUSD, "buy", 1, 1.1, 1.101, lookup)).toBeCloseTo(100, 6);
    expect(profitUsd(INSTRUMENT_MAP.EURUSD, "sell", 1, 1.1, 1.101, lookup)).toBeCloseTo(-100, 6);
  });

  it("converts yen profit to dollars through USDJPY", () => {
    expect(profitUsd(INSTRUMENT_MAP.USDJPY, "buy", 1, 150, 151, lookup)).toBeCloseTo(100_000 / 150.005, 2);
  });

  it("converts a pound-quoted index through GBPUSD", () => {
    expect(profitUsd(INSTRUMENT_MAP.UK100, "buy", 2, 8300, 8310, lookup)).toBeCloseTo(20 * 1.25006, 4);
  });

  it("returns null when no conversion price is known yet", () => {
    expect(profitUsd(INSTRUMENT_MAP.EURAUD, "buy", 1, 1.6, 1.61, lookup)).toBeNull();
  });

  it("caps leverage per market: gold at 1:30, crypto at 1:3", () => {
    expect(marginUsd(INSTRUMENT_MAP.EURUSD, 1, 1.1, 100, lookup)).toBeCloseTo(1100, 6);
    expect(marginUsd(INSTRUMENT_MAP.XAUUSD, 1, 2600, 100, lookup)).toBeCloseTo((100 * 2600) / 30, 6);
    expect(marginUsd(INSTRUMENT_MAP.BTCUSD, 0.5, 60000, 100, lookup)).toBeCloseTo(10000, 6);
  });
});

describe("order checks", () => {
  it("validates lot sizes", () => {
    expect(checkVolume(INSTRUMENT_MAP.EURUSD, 0.1)).toEqual({ volume: 0.1 });
    expect(checkVolume(INSTRUMENT_MAP.EURUSD, 0.005)).toHaveProperty("error");
    expect(checkVolume(INSTRUMENT_MAP.EURUSD, 0.015)).toHaveProperty("error");
    expect(checkVolume(INSTRUMENT_MAP.EURUSD, 51)).toHaveProperty("error");
  });

  it("turns a share of a position into whole lot steps, rounding down", () => {
    const eur = INSTRUMENT_MAP.EURUSD;
    expect([0.25, 0.5, 0.75, 1].map((f) => shareOfLots(eur, 2, f))).toEqual([0.5, 1, 1.5, 2]);
    expect([0.25, 0.5, 0.75, 1].map((f) => shareOfLots(eur, 0.3, f))).toEqual([0.07, 0.15, 0.22, 0.3]);
    expect(shareOfLots(eur, 4.74, 0.75)).toBe(3.55);
    expect(shareOfLots(eur, 0.03, 0.25)).toBeNull();
    expect(shareOfLots(eur, 0.01, 1)).toBe(0.01);
  });

  it("keeps trailing stops a distance behind the closing price and only ever tightens them", () => {
    const eur = INSTRUMENT_MAP.EURUSD;
    const q = { symbol: "EURUSD", bid: 1.1, ask: 1.1002, time: 0 };
    expect(trailedStop(eur, "buy", null, 20, q)).toBe(1.098);
    expect(trailedStop(eur, "buy", 1.0975, 20, q)).toBe(1.098);
    expect(trailedStop(eur, "buy", 1.099, 20, q)).toBeNull();
    expect(trailedStop(eur, "sell", null, 20, q)).toBe(1.1022);
    expect(trailedStop(eur, "sell", 1.101, 20, q)).toBeNull();
    expect(checkTrail(INSTRUMENT_MAP.XAUUSD, 12.34)).toEqual({ pips: 12.3 });
    expect(checkTrail(eur, 0.5)).toHaveProperty("error");
    expect(checkTrail(eur, 10_000)).toHaveProperty("error");
    expect(checkTrail(INSTRUMENT_MAP.US30, 50)).toEqual({ pips: 50 });
  });

  it("checks take profit steps: winning side, each farther, inside the target, leaving lots for the last", () => {
    const eur = INSTRUMENT_MAP.EURUSD;
    const ok = checkTpLevels(eur, "buy", 1.1, 1, [{ price: 1.1020004, volume: 0.3 }, { price: 1.104, volume: 0.33 }], 1.106);
    expect(ok).toEqual({ levels: [{ price: 1.102, volume: 0.3 }, { price: 1.104, volume: 0.33 }] });
    expect(checkTpLevels(eur, "sell", 1.1, 1, [{ price: 1.098, volume: 0.5 }], null)).toEqual({ levels: [{ price: 1.098, volume: 0.5 }] });
    expect(checkTpLevels(eur, "buy", 1.1, 1, [], 1.106)).toEqual({ levels: [] });
    const err = (r: ReturnType<typeof checkTpLevels>) => ("error" in r ? r.error : "");
    expect(err(checkTpLevels(eur, "buy", 1.1, 1, [{ price: 1.099, volume: 0.3 }], 1.106))).toContain("بالاتر از قیمت");
    expect(err(checkTpLevels(eur, "sell", 1.1, 1, [{ price: 1.101, volume: 0.3 }], null))).toContain("پایین‌تر از قیمت");
    expect(err(checkTpLevels(eur, "buy", 1.1, 1, [{ price: 1.104, volume: 0.3 }, { price: 1.102, volume: 0.3 }], 1.106))).toContain("از مرحله قبل دورتر");
    expect(err(checkTpLevels(eur, "buy", 1.1, 1, [{ price: 1.107, volume: 0.3 }], 1.106))).toContain("نهایی");
    expect(err(checkTpLevels(eur, "buy", 1.1, 1, [{ price: 1.102, volume: 0.005 }], 1.106))).toContain("حجم مرحله ۱");
    expect(err(checkTpLevels(eur, "buy", 1.1, 1, [{ price: 1.102, volume: 0.5 }, { price: 1.104, volume: 0.5 }], 1.106))).toContain("کمتر از حجم پوزیشن");
    expect("levels" in checkTpLevels(eur, "buy", 1.1, 1, [{ price: 1.102, volume: 0.5 }, { price: 1.104, volume: 0.49 }], 1.106)).toBe(true);
    const five = [1, 2, 3, 4, 5].map((k) => ({ price: 1.1 + k / 1000, volume: 0.1 }));
    expect(err(checkTpLevels(eur, "buy", 1.1, 1, five, null))).toContain("حداکثر");

    expect(tpReached("buy", 1.102, q("EURUSD", 1.102, 1.1021))).toBe(true);
    expect(tpReached("buy", 1.102, q("EURUSD", 1.1019, 1.102))).toBe(false);
    expect(tpReached("sell", 1.098, q("EURUSD", 1.0979, 1.098))).toBe(true);
    expect(tpReached("sell", 1.098, q("EURUSD", 1.098, 1.0981))).toBe(false);
  });

  it("puts stops on the losing side and targets on the winning side", () => {
    expect(checkStops("buy", 1.1, 1.09, 1.12)).toBeNull();
    expect(checkStops("buy", 1.1, 1.11, null)).not.toBeNull();
    expect(checkStops("sell", 1.1, 1.11, 1.08)).toBeNull();
    expect(checkStops("sell", 1.1, null, 1.12)).not.toBeNull();
  });

  it("places and triggers pending orders against the right side of the quote", () => {
    const now = q("EURUSD", 1.1, 1.1001);
    expect(checkPendingPrice("buy_limit", 1.09, now)).toBeNull();
    expect(checkPendingPrice("buy_limit", 1.11, now)).not.toBeNull();
    expect(checkPendingPrice("sell_stop", 1.09, now)).toBeNull();
    expect(pendingTriggered("buy_limit", 1.09, q("EURUSD", 1.0898, 1.0899))).toBe(true);
    expect(pendingTriggered("buy_stop", 1.11, q("EURUSD", 1.1099, 1.11))).toBe(true);
    expect(pendingTriggered("sell_limit", 1.11, q("EURUSD", 1.1099, 1.11))).toBe(false);
  });

  it("closes buys on the bid and sells on the ask, stop first", () => {
    expect(stopHit("buy", 1.09, 1.12, q("EURUSD", 1.09, 1.0901))).toBe("sl");
    expect(stopHit("buy", 1.09, 1.12, q("EURUSD", 1.1199, 1.12))).toBe(null);
    expect(stopHit("sell", 1.11, 1.08, q("EURUSD", 1.0799, 1.08))).toBe("tp");
  });
});

describe("challenge loss limits", () => {
  const rules = { maxDailyLoss: 5, maxTotalLoss: 10 };
  it("sets the total floor from the starting balance and the daily floor from the previous day's balance", () => {
    expect(lossFloors(100_000_00, 104_000_00, rules)).toEqual({ daily: 98_800_00, total: 90_000_00 });
    expect(lossFloors(100_000_00, 97_000_00, rules)).toEqual({ daily: 92_150_00, total: 90_000_00 });
  });
  it("reports the breach", () => {
    const floors = lossFloors(100_000_00, 100_000_00, rules);
    expect(breachOf(95_000_01, floors)).toBeNull();
    expect(breachOf(95_000_00, floors)).toBe("daily");
    expect(breachOf(89_999_00, floors)).toBe("total");
  });
});

describe("candles", () => {
  it("starts forex daily candles at 17:00 New York and crypto at UTC midnight", () => {
    const t = Date.UTC(2026, 6, 15, 22, 30);
    expect(new Date(bucketStart("1D", t, "forex")).toISOString()).toBe("2026-07-15T21:00:00.000Z");
    expect(new Date(bucketStart("1D", t, "crypto")).toISOString()).toBe("2026-07-15T00:00:00.000Z");
    const winter = Date.UTC(2026, 0, 15, 23, 0);
    expect(new Date(bucketStart("1D", winter, "forex")).toISOString()).toBe("2026-01-15T22:00:00.000Z");
  });

  it("aggregates minute bars and merges a forming bar idempotently", () => {
    const base = Date.UTC(2026, 6, 15, 10, 0);
    const bars: Bar[] = Array.from({ length: 10 }, (_, i) => ({ time: base + i * 60_000, open: 1 + i, high: 2 + i, low: 0.5 + i, close: 1.5 + i }));
    const five = aggregate(bars, "5m", "forex");
    expect(five).toHaveLength(2);
    expect(five[0]).toEqual({ time: base, open: 1, high: 6, low: 0.5, close: 5.5 });
    const forming = { time: base + 10 * 60_000, open: 11, high: 12, low: 10, close: 11 };
    mergeBar(five, forming, "5m", "forex");
    mergeBar(five, { ...forming, high: 13, close: 12.5 }, "5m", "forex");
    expect(five).toHaveLength(3);
    expect(five[2]).toMatchObject({ open: 11, high: 13, low: 10, close: 12.5 });
  });
});

describe("dragging a position's line out on the chart", () => {
  const q = { symbol: "EURUSD", bid: 1.1, ask: 1.1002, time: 0 };
  it("sets the take profit towards profit and the stop loss towards loss, from the price it would close at", () => {
    expect(draggedOutField("buy", 1.105, q)).toBe("tp");
    expect(draggedOutField("buy", 1.095, q)).toBe("sl");
    expect(draggedOutField("sell", 1.095, q)).toBe("tp");
    expect(draggedOutField("sell", 1.105, q)).toBe("sl");
    expect(draggedOutField("sell", 1.1001, q)).toBe("tp");
    expect(draggedOutField("sell", 1.1003, q)).toBe("sl");
  });
});

describe("isShortTrade", () => {
  it("is a challenge or Real-account trade closed under 30 seconds after opening", () => {
    for (const phase of ["phase1", "phase2", "funded"]) {
      expect(isShortTrade(phase, 0, 29_999)).toBe(true);
      expect(isShortTrade(phase, 0, 30_000)).toBe(false);
    }
    expect(isShortTrade("demo", 0, 1_000)).toBe(false);
    expect(isShortTrade("tournament", 0, 1_000)).toBe(false);
  });
});
