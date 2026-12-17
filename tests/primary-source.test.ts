import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bar } from "@/lib/trading/candles";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import type { Quote } from "@/lib/trading/math";
import type { Feed, FeedId } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";

const NOW = Date.UTC(2026, 9, 7, 10);
const bar = (close: number): Bar[] => [{ time: NOW - 3_600_000, open: close, high: close, low: close, close }];
const later = <T,>(ms: number, value: T) => () => new Promise<T>((r) => setTimeout(() => r(value), ms));

function fakeFeed(id: FeedId, supports: (s: string) => boolean, extra: Partial<Feed> = {}) {
  const listeners: ((q: Quote) => void)[] = [];
  const calls: string[][] = [];
  const feed: Feed = {
    id,
    live: true,
    supports: (inst) => supports(inst.id),
    setSymbols: (s) => void calls.push([...s].sort()),
    onQuote: (l) => void listeners.push(l),
    status: () => ({ id, connected: true, lastTickAt: null, error: null }),
    stop: () => {},
    ...extra,
  };
  return { feed, calls, emit: (q: Quote) => listeners.forEach((l) => l(q)) };
}

const crypto = (s: string) => INSTRUMENT_MAP[s].group === "crypto";

describe("a primary price source (OANDA)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps AllTick off its symbols, for prices and for candles", async () => {
    const alltickHistory = vi.fn(async () => bar(9));
    const binance = fakeFeed("binance", crypto);
    const oanda = fakeFeed("oanda", (s) => !crypto(s), { primary: true, history: async () => bar(1) });
    const alltick = fakeFeed("alltick", () => true, { yieldToPrimary: true, historyFallback: true, history: alltickHistory });
    const duka = fakeFeed("dukascopy", (s) => !crypto(s), { history: async () => bar(3) });
    const hub = new MarketHub({ feed: "live", feeds: [binance.feed, oanda.feed, alltick.feed, duka.feed] });
    hub.watch(["EURUSD", "XAUUSD", "BTCUSD"]);

    expect(oanda.calls.at(-1)).toEqual(["EURUSD", "XAUUSD"]);
    expect(alltick.calls.at(-1)).toEqual(["BTCUSD"]);
    expect(duka.calls.at(-1)).toEqual(["EURUSD", "XAUUSD"]);
    alltick.emit({ symbol: "EURUSD", bid: 9, ask: 9.1, time: NOW });
    expect(hub.quote("EURUSD")).toBeUndefined();
    oanda.emit({ symbol: "EURUSD", bid: 1.1, ask: 1.1001, time: NOW });
    expect(hub.quote("EURUSD")?.bid).toBe(1.1);

    expect((await hub.history("XAUUSD", "15m", 100))[0].close).toBe(1);
    expect(alltickHistory).not.toHaveBeenCalled();
    hub.stop();
  });

  it("waits for its candles even when slow, and is asked first again soon after a failure", async () => {
    let oandaFails = false;
    const oandaHistory = vi.fn(async () => {
      if (oandaFails) throw new Error("api-fxpractice.oanda.com: ECONNRESET");
      return later(8_000, bar(1))();
    });
    const dukaHistory = vi.fn(async () => bar(3));
    const alltickHistory = vi.fn(async () => bar(9));
    const oanda = fakeFeed("oanda", (s) => !crypto(s), { primary: true, history: oandaHistory });
    const alltick = fakeFeed("alltick", () => true, { yieldToPrimary: true, historyFallback: true, history: alltickHistory });
    const duka = fakeFeed("dukascopy", (s) => !crypto(s), { history: dukaHistory });
    const hub = new MarketHub({ feed: "live", feeds: [oanda.feed, alltick.feed, duka.feed] });

    const slow = hub.history("EURUSD", "1h", 100);
    await vi.advanceTimersByTimeAsync(8_100);
    expect((await slow)[0].close).toBe(1);
    expect(dukaHistory).not.toHaveBeenCalled();

    oandaFails = true;
    expect((await hub.history("GBPUSD", "1h", 100))[0].close).toBe(3);
    oandaFails = false;
    expect((await hub.history("USDJPY", "1h", 100))[0].close).toBe(3);
    expect(oandaHistory).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(31_000);
    const back = hub.history("AUDUSD", "1h", 100);
    await vi.advanceTimersByTimeAsync(8_100);
    expect((await back)[0].close).toBe(1);
    expect(alltickHistory).not.toHaveBeenCalled();
    hub.stop();
  });
});
