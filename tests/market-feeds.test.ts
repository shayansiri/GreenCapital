import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aggregate, historyCount, type Bar, type Timeframe } from "@/lib/trading/candles";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import type { Quote } from "@/lib/trading/math";
import { parseApiMinuteCandles, parseApiTicks, parseDatafeedMinutes, dukascopyCode } from "@/server/trading/feeds/dukascopy-format";
import { createBinanceFeed, parseBookTicker, parseKlines } from "@/server/trading/feeds/binance";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";

const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, "fixtures", name));
const DAY0 = Date.UTC(2024, 0, 15);

describe("Dukascopy formats", () => {
  it("reads a real datafeed minute file (fixture from BackTest-Platform)", () => {
    const minutes = parseDatafeedMinutes(fixture("EURUSD_2024-01-15_min_1.bi5"), 1e5, DAY0);
    const five = aggregate(minutes, "5m", "forex");
    const expected: Record<string, number[]> = JSON.parse(fixture("EURUSD_2024-01-15_expected.json").toString());
    expect(five).toHaveLength(276);
    for (const bar of five) {
      const want = expected[String((bar.time - DAY0) / 300_000)];
      expect(want).toBeDefined();
      expect([bar.open, bar.high, bar.low, bar.close].map((v) => Math.round(v * 1e5))).toEqual(want);
    }
  });

  it("decodes delta-encoded API candles", () => {
    const minutes = parseDatafeedMinutes(fixture("EURUSD_2024-01-15_min_1.bi5"), 1e5, DAY0).slice(0, 50);
    const mult = 0.00001;
    const u = (v: number) => Math.round(v / mult);
    const api = { timestamp: DAY0, shift: 60_000, multiplier: mult, open: minutes[0].open, high: minutes[0].high, low: minutes[0].low, close: minutes[0].close, times: [] as number[], opens: [] as number[], highs: [] as number[], lows: [] as number[], closes: [] as number[], volumes: [] as number[] };
    let prev = minutes[0];
    let lastStep = 0;
    for (const b of minutes) {
      const step = (b.time - DAY0) / 60_000;
      api.times.push(step - lastStep);
      lastStep = step;
      api.opens.push(u(b.open) - u(prev.open));
      api.highs.push(u(b.high) - u(prev.high));
      api.lows.push(u(b.low) - u(prev.low));
      api.closes.push(u(b.close) - u(prev.close));
      api.volumes.push(1);
      prev = b;
    }
    expect(parseApiMinuteCandles(api)).toEqual(minutes);
  });

  it("decodes API ticks with asks, and adds the usual spread when asks are missing", () => {
    const t0 = Date.UTC(2026, 9, 7, 10);
    const reply = { timestamp: t0, multiplier: 0.00001, bid: 1.085, ask: 1.08508, times: [0, 250, 400], bids: [0, 3, -5], asks: [0, 2, -4] };
    expect(parseApiTicks(reply, 0.0001)).toEqual([
      { time: t0, bid: 1.085, ask: 1.08508 },
      { time: t0 + 250, bid: 1.08503, ask: 1.0851 },
      { time: t0 + 650, bid: 1.08498, ask: 1.08506 },
    ]);
    const noAsk = { timestamp: t0, multiplier: 0.001, bid: 2650.5, times: [10], bids: [0] };
    expect(parseApiTicks(noAsk, 0.25)).toEqual([{ time: t0 + 10, bid: 2650.5, ask: 2650.75 }]);
    expect(() => parseApiTicks({ nonsense: true }, 0.1)).toThrow();
  });

  it("names instruments the way the API does", () => {
    expect(dukascopyCode("EURUSD")).toBe("EUR-USD");
    expect(dukascopyCode("USA30IDXUSD")).toBe("USA30.IDX-USD");
    expect(dukascopyCode("LIGHTCMDUSD")).toBe("LIGHT.CMD-USD");
  });
});

describe("Binance formats", () => {
  it("reads bookTicker messages and klines", () => {
    expect(parseBookTicker({ u: 1, s: "BTCUSDT", b: "65000.10", B: "1", a: "65000.20", A: "2" }, 5)).toEqual({ binance: "BTCUSDT", bid: 65000.1, ask: 65000.2, time: 5 });
    expect(parseBookTicker({ result: null, id: 1 }, 5)).toBeNull();
    expect(parseKlines([[1000, "1", "2", "0.5", "1.5", "10"]])).toEqual([{ time: 1000, open: 1, high: 2, low: 0.5, close: 1.5 }]);
  });
});

function fakeFeed(id: "binance" | "dukascopy", supports: (s: string) => boolean, history: Bar[] = []) {
  const listeners: ((q: Quote) => void)[] = [];
  const calls: string[][] = [];
  const feed: Feed = {
    id,
    live: true,
    supports: (inst) => supports(inst.id),
    setSymbols: (s) => void calls.push([...s].sort()),
    onQuote: (l) => void listeners.push(l),
    history: async () => history.map((b) => ({ ...b })),
    status: () => ({ id, connected: true, lastTickAt: null, error: null }),
    stop: () => {},
  };
  return { feed, calls, emit: (q: Quote) => listeners.forEach((l) => l(q)) };
}

describe("market hub", () => {
  it("routes symbols to feeds and also watches the majors needed for USD conversion", () => {
    const crypto = fakeFeed("binance", (s) => s.endsWith("USD") && INSTRUMENT_MAP[s].group === "crypto");
    const fx = fakeFeed("dukascopy", (s) => INSTRUMENT_MAP[s].group !== "crypto");
    const hub = new MarketHub({ feed: "live", feeds: [crypto.feed, fx.feed] });
    const stop = hub.watch(["BTCUSD", "GBPJPY", "GER40"]);
    expect(crypto.calls.at(-1)).toEqual(["BTCUSD"]);
    expect(fx.calls.at(-1)).toEqual(["EURUSD", "GBPJPY", "GER40", "USDJPY"]);
    stop();
    expect(fx.calls.at(-1)).toEqual([]);
  });

  it("builds minute bars from live bids and refuses stale or missing quotes", () => {
    const fx = fakeFeed("dukascopy", () => true);
    const hub = new MarketHub({ feed: "live", feeds: [fx.feed] });
    const eur = INSTRUMENT_MAP.EURUSD;
    const t = Date.UTC(2026, 9, 7, 10, 0, 5);
    expect(hub.untradableReason(eur, t)).toMatch(/دریافت نشده/);
    fx.emit({ symbol: "EURUSD", bid: 1.1, ask: 1.1001, time: t });
    fx.emit({ symbol: "EURUSD", bid: 1.102, ask: 1.1021, time: t + 10_000 });
    fx.emit({ symbol: "EURUSD", bid: 1.099, ask: 1.0991, time: t + 20_000 });
    expect(hub.lastMinute("EURUSD")).toEqual({ time: Date.UTC(2026, 9, 7, 10, 0), open: 1.1, high: 1.102, low: 1.099, close: 1.099 });
    expect(hub.untradableReason(eur, t + 30_000)).toBeNull();
    expect(hub.untradableReason(eur, t + 10 * 60_000)).toMatch(/به‌روز نیست/);
    expect(hub.untradableReason(eur, Date.UTC(2026, 9, 10, 12))).toMatch(/بسته/);
  });

  it("folds live minutes into history candles", async () => {
    const start = Date.UTC(2026, 9, 7, 10, 0);
    const fx = fakeFeed("dukascopy", () => true, [{ time: start, open: 1, high: 1.2, low: 0.9, close: 1.1 }]);
    const hub = new MarketHub({ feed: "live", feeds: [fx.feed] });
    hub.push({ symbol: "EURUSD", bid: 1.3, ask: 1.3001, time: start + 4 * 60_000 });
    hub.push({ symbol: "EURUSD", bid: 1.25, ask: 1.2501, time: start + 6 * 60_000 });
    const bars = await hub.history("EURUSD", "5m", 10);
    expect(bars).toEqual([
      { time: start, open: 1, high: 1.3, low: 0.9, close: 1.3 },
      { time: start + 5 * 60_000, open: 1.25, high: 1.25, low: 1.25, close: 1.25 },
    ]);
  });
});

describe("Dukascopy history over a route that drops requests", () => {
  const DAY = 86_400_000;
  const dirs: string[] = [];
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const apiDay = (start: number) => ({
    timestamp: start,
    multiplier: 0.00001,
    shift: 60_000,
    open: 1.1,
    high: 1.1,
    low: 1.1,
    close: 1.1,
    times: [0, 1, 1],
    opens: [0, 0, 0],
    highs: [0, 0, 0],
    lows: [0, 0, 0],
    closes: [0, 0, 0],
  });
  const failDay = Math.floor(Date.now() / DAY) * DAY - 3 * DAY;
  const hitsFailDay = (url: string) => {
    const d = new Date(failDay);
    const api = `/BID/${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    const feed = `/${d.getUTCFullYear()}/${String(d.getUTCMonth()).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}/BID_candles`;
    return url.includes(api) || url.includes(feed);
  };

  async function load(fails: (url: string, call: number) => boolean) {
    const dir = mkdtempSync(path.join(tmpdir(), "duka-"));
    dirs.push(dir);
    vi.stubEnv("MARKET_DIR", dir);
    vi.resetModules();
    const { createDukascopyFeed } = await import("@/server/trading/feeds/dukascopy");
    const { incompleteHistory } = await import("@/server/trading/feeds/types");
    const calls = new Map<string, number>();
    vi.stubGlobal("fetch", async (url: string) => {
      const n = (calls.get(url) ?? 0) + 1;
      calls.set(url, n);
      if (fails(url, n)) throw new Error("connection reset");
      if (url.includes("/candles/minute/")) {
        const m = /BID\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
        const start = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : Number(new URL(url).searchParams.get("from"));
        return Response.json(apiDay(start));
      }
      return new Response(null, { status: 404 });
    });
    const feed = createDukascopyFeed();
    const bars = await feed.history!(INSTRUMENT_MAP.EURUSD, "15m", 2000);
    feed.stop();
    return { bars, calls, incomplete: incompleteHistory.has(bars) };
  }

  it("asks again for a day that failed once, and the chart has it", async () => {
    const { bars, calls, incomplete } = await load((url, n) => hitsFailDay(url) && n === 1);
    expect(bars.some((b) => b.time === failDay)).toBe(true);
    expect(bars).toHaveLength(10);
    expect(incomplete).toBe(false);
    expect([...calls].filter(([url]) => hitsFailDay(url) && url.includes("/candles/minute/")).map(([, n]) => n)).toEqual([2]);
  }, 20_000);

  it("leaves a day out after three failed tries and marks the answer incomplete", async () => {
    const { bars, incomplete } = await load((url) => hitsFailDay(url));
    expect(bars.some((b) => b.time === failDay)).toBe(false);
    expect(bars).toHaveLength(9);
    expect(incomplete).toBe(true);
  }, 20_000);
});

describe("Dukascopy history warm-up in the background", () => {
  const DAY = 86_400_000;
  const dirs: string[] = [];
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.restoreAllMocks();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const today = Math.floor(Date.now() / DAY) * DAY;
  const dayOf = (url: string) => {
    const api = /BID\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
    if (api) return Date.UTC(Number(api[1]), Number(api[2]) - 1, Number(api[3]));
    const feed = /\/(\d{4})\/(\d{2})\/(\d{2})\/BID_candles/.exec(url);
    return feed ? Date.UTC(Number(feed[1]), Number(feed[2]), Number(feed[3])) : null;
  };

  it("loads the missing settled days of every symbol onto disk, skips days already there, and tries failed days again", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "warm-"));
    dirs.push(dir);
    vi.stubEnv("MARKET_DIR", dir);
    vi.stubEnv("MARKET_WARMUP_DELAY_MS", "1");
    vi.stubEnv("MARKET_WARMUP_PAUSE_MS", "1");
    vi.stubEnv("MARKET_WARMUP_RETRY_MS", "1");
    vi.stubEnv("MARKET_WARMUP_DAYS", "3");
    vi.stubEnv("MARKET_WARMUP_DEEP_DAYS", "3");
    vi.resetModules();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { createDukascopyFeed } = await import("@/server/trading/feeds/dukascopy");
    const eurDir = path.join(dir, "dukascopy", "EURUSD");
    const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    mkdirSync(eurDir, { recursive: true });
    writeFileSync(path.join(eurDir, `${ymd(today - 3 * DAY)}.json`), "[]");
    const calls = new Map<string, number>();
    let gbpFailures = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      const day = dayOf(url);
      if (day === null) return new Response(null, { status: 404 });
      calls.set(url, (calls.get(url) ?? 0) + 1);
      if (url.includes("GBP-USD") && day === today - 2 * DAY && gbpFailures < 2) {
        gbpFailures++;
        throw new Error("connection reset");
      }
      return Response.json({ timestamp: day, multiplier: 0.00001, shift: 60_000, open: 1.1, high: 1.1, low: 1.1, close: 1.1, times: [0], opens: [0], highs: [0], lows: [0], closes: [0] });
    });
    const feed = createDukascopyFeed();
    feed.setSymbols(["EURUSD"]);
    const file = (sym: string, back: number) => path.join(dir, "dukascopy", sym, `${ymd(today - back * DAY)}.json`);
    await vi.waitFor(() => {
      expect(existsSync(file("GBPUSD", 2))).toBe(true);
      expect(existsSync(file("USDJPY", 3))).toBe(true);
      expect(existsSync(file("XAUUSD", 2))).toBe(true);
    }, { timeout: 15_000 });
    feed.stop();
    expect(existsSync(file("EURUSD", 2))).toBe(true);
    expect(existsSync(path.join(dir, "dukascopy", "EURUSD", `${ymd(today)}.json`))).toBe(false);
    expect([...calls.keys()].filter((u) => u.includes("EUR-USD") && dayOf(u) === today - 3 * DAY)).toEqual([]);
    expect(gbpFailures).toBe(2);
    expect([...calls.keys()].filter((u) => u.includes("GBP-USD") && dayOf(u) === today - 2 * DAY && u.includes("/candles/minute/")).length).toBeGreaterThan(0);
  }, 30_000);

  it("does nothing when MARKET_WARMUP is off", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "warm-off-"));
    dirs.push(dir);
    vi.stubEnv("MARKET_DIR", dir);
    vi.stubEnv("MARKET_WARMUP", "off");
    vi.stubEnv("MARKET_WARMUP_DELAY_MS", "1");
    vi.resetModules();
    const { createDukascopyFeed } = await import("@/server/trading/feeds/dukascopy");
    const fetched = vi.fn(async (_url: string) => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetched);
    const feed = createDukascopyFeed();
    feed.setSymbols(["EURUSD"]);
    await new Promise((r) => setTimeout(r, 300));
    feed.stop();
    expect(fetched.mock.calls.some(([u]) => String(u).includes("/candles/minute/") && String(u).includes("/BID/"))).toBe(false);
  });
});

describe("history depth", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads at least a week of candles on every timeframe", () => {
    const week = 7 * 24 * 60 * 60_000;
    for (const [tf, ms] of Object.entries({ "1m": 60_000, "5m": 300_000, "15m": 900_000, "30m": 1_800_000, "1h": 3_600_000, "4h": 14_400_000, "1D": 86_400_000 } as const)) {
      expect(historyCount(tf as Timeframe) * ms).toBeGreaterThanOrEqual(week);
      expect(historyCount(tf as Timeframe)).toBeGreaterThanOrEqual(600);
    }
  });

  it("asks Binance for a week of one-minute klines in pages of 1000, the older ones together", async () => {
    const minute = 60_000;
    const last = Math.floor(Date.UTC(2026, 9, 7, 10) / minute) * minute;
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      const q = new URL(url).searchParams;
      const limit = Number(q.get("limit"));
      const end = q.has("endTime") ? Math.floor(Number(q.get("endTime")) / minute) * minute : last;
      const rows = Array.from({ length: limit }, (_, i) => end - (limit - 1 - i) * minute).map((t) => [t, "65000", "65010", "64990", "65005", "1"]);
      return Response.json(rows);
    });
    const feed = createBinanceFeed();
    const bars = await feed.history!(INSTRUMENT_MAP.BTCUSD, "1m", historyCount("1m"));
    feed.stop();
    expect(bars).toHaveLength(10_081);
    expect(bars[0].time).toBe(last - 7 * 24 * 60 * minute);
    expect(bars.at(-1)!.time).toBe(last);
    expect(bars.every((b, i) => i === 0 || b.time - bars[i - 1].time === minute)).toBe(true);
    expect(urls).toHaveLength(11);
  });
});
