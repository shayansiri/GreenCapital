import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bar } from "@/lib/trading/candles";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import type { Quote } from "@/lib/trading/math";
import { alltickCode, createAlltickFeed, parseAlltickFrame, parseAlltickKlines, parseCodeOverrides } from "@/server/trading/feeds/alltick";
import { incompleteHistory, type Feed, type FeedId } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";

const NOW = Date.UTC(2026, 9, 7, 10);

class FakeSocket {
  static last: FakeSocket;
  sent: { cmd_id: number; seq_id: number; trace: string; data: Record<string, unknown> }[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.last = this;
  }
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close() {
    this.onclose?.();
  }
  open() {
    this.onopen?.();
  }
  receive(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  fail() {
    this.onerror?.();
  }
}

const depth = (code: string, bid: string, ask: string, tick_time: number) => ({
  cmd_id: 22999,
  data: { code, seq: 1, tick_time, bids: [{ price: bid, volume: "0" }], asks: [{ price: ask, volume: "0" }] },
});

function setup(maxSymbols = 5) {
  const quotes: Quote[] = [];
  const feed = createAlltickFeed({
    wsUrl: "wss://quote.example.test/quote-b-ws-api",
    apiUrl: "https://quote.example.test/quote-b-api",
    token: "TOKEN-c-app",
    maxSymbols,
    httpIntervalMs: 10_000,
    codes: {},
    WebSocketImpl: FakeSocket as unknown as new (url: string) => WebSocket,
  });
  feed.onQuote((q) => quotes.push(q));
  return { feed, quotes };
}

describe("AllTick feed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("names products the way AllTick does", () => {
    expect(alltickCode(INSTRUMENT_MAP.EURUSD)).toBe("EURUSD");
    expect(alltickCode(INSTRUMENT_MAP.XAUUSD)).toBe("GOLD");
    expect(alltickCode(INSTRUMENT_MAP.XAGUSD)).toBe("Silver");
    expect(alltickCode(INSTRUMENT_MAP.USOIL)).toBe("USOIL");
    expect(alltickCode(INSTRUMENT_MAP.BTCUSD)).toBe("BTCUSDT");
    expect(alltickCode(INSTRUMENT_MAP.NAS100)).toBeNull();
    const extra = parseCodeOverrides(" nas100 = NAS100 ,US30=US30,broken");
    expect(extra).toEqual({ NAS100: "NAS100", US30: "US30" });
    expect(alltickCode(INSTRUMENT_MAP.NAS100, extra)).toBe("NAS100");
  });

  it("reads order-book pushes, replies and klines", () => {
    expect(parseAlltickFrame(JSON.stringify(depth("EURUSD", "1.08493", "1.08501", NOW)))).toEqual({ kind: "depth", code: "EURUSD", bid: 1.08493, ask: 1.08501, time: NOW });
    expect(parseAlltickFrame(JSON.stringify(depth("GOLD", "2650.1", "2650.4", NOW / 1000)))).toMatchObject({ time: NOW });
    expect(parseAlltickFrame(JSON.stringify({ ret: 401, msg: "token invalid", cmd_id: 22003, seq_id: 1, trace: "x", data: {} }))).toEqual({ kind: "reply", cmd: 22003, ret: 401, msg: "token invalid" });
    expect(parseAlltickFrame(JSON.stringify({ cmd_id: 22999, data: { code: "EURUSD", bids: [], asks: [] } }))).toBeNull();
    expect(parseAlltickFrame("nope")).toBeNull();
    expect(
      parseAlltickKlines({
        ret: 200,
        data: {
          kline_list: [
            { timestamp: "1677829260", open_price: "136.412", close_price: "136.401", high_price: "136.415", low_price: "136.397" },
            { timestamp: "1677829200", open_price: "136.421", close_price: "136.412", high_price: "136.422", low_price: "136.407" },
          ],
        },
      }),
    ).toEqual([
      { time: 1677829200000, open: 136.421, high: 136.422, low: 136.407, close: 136.412 },
      { time: 1677829260000, open: 136.412, high: 136.415, low: 136.397, close: 136.401 },
    ]);
  });

  it("connects with the token, subscribes to the order book and passes on every tick", () => {
    const { feed, quotes } = setup();
    feed.setSymbols(["EURUSD", "XAUUSD", "NAS100"]);
    const ws = FakeSocket.last;
    expect(ws.url).toBe("wss://quote.example.test/quote-b-ws-api?token=TOKEN-c-app");
    ws.open();
    expect(ws.sent).toHaveLength(1);
    expect(ws.sent[0]).toMatchObject({ cmd_id: 22002, data: { symbol_list: [{ code: "EURUSD", depth_level: 1 }, { code: "GOLD", depth_level: 1 }] } });
    expect(typeof ws.sent[0].seq_id).toBe("number");
    expect(ws.sent[0].trace.length).toBeGreaterThan(0);
    ws.receive({ ret: 200, msg: "ok", cmd_id: 22003, seq_id: 1, trace: "t", data: {} });
    expect(feed.status()).toMatchObject({ connected: true, error: null });

    ws.receive(depth("EURUSD", "1.08493", "1.08501", NOW - 30));
    ws.receive(depth("GOLD", "2650.10", "2650.40", NOW - 20));
    ws.receive(depth("GBPUSD", "1.27", "1.2701", NOW - 10));
    expect(quotes).toEqual([
      { symbol: "EURUSD", bid: 1.08493, ask: 1.08501, time: NOW - 30 },
      { symbol: "XAUUSD", bid: 2650.1, ask: 2650.4, time: NOW - 20 },
    ]);
  });

  it("keeps a second between requests, sends only the latest subscription and beats every 10 s", () => {
    const { feed } = setup();
    feed.setSymbols(["EURUSD"]);
    const ws = FakeSocket.last;
    ws.open();
    feed.setSymbols(["EURUSD", "GBPUSD"]);
    feed.setSymbols(["EURUSD", "USDJPY"]);
    expect(ws.sent).toHaveLength(1);
    vi.advanceTimersByTime(1100);
    expect(ws.sent).toHaveLength(2);
    expect(ws.sent[1].data).toEqual({ symbol_list: [{ code: "EURUSD", depth_level: 1 }, { code: "USDJPY", depth_level: 1 }] });
    vi.advanceTimersByTime(10_000);
    expect(ws.sent.at(-1)).toMatchObject({ cmd_id: 22000, data: {} });
    const count = ws.sent.length;
    feed.setSymbols([]);
    feed.setSymbols(["EURUSD", "USDJPY"]);
    vi.advanceTimersByTime(5000);
    expect(ws.sent).toHaveLength(count);
  });

  it("streams only as many symbols as the plan allows, most important first", () => {
    const { feed } = setup(2);
    feed.setSymbols(["XAUUSD", "EURUSD", "GBPUSD", "USDJPY"]);
    FakeSocket.last.open();
    expect(FakeSocket.last.sent[0].data).toEqual({ symbol_list: [{ code: "GOLD", depth_level: 1 }, { code: "EURUSD", depth_level: 1 }] });
  });

  it("tries again when the first connection fails without a close event", () => {
    const { feed } = setup();
    feed.setSymbols(["EURUSD"]);
    const first = FakeSocket.last;
    first.fail();
    expect(feed.status()).toMatchObject({ connected: false, error: "AllTick WebSocket error" });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("AllTick: cannot connect to quote.example.test"));
    vi.advanceTimersByTime(3_000);
    const second = FakeSocket.last;
    expect(second).not.toBe(first);
    first.close();
    second.open();
    expect(second.sent[0]).toMatchObject({ cmd_id: 22002 });
    expect(feed.status().connected).toBe(true);
  });

  it("reports a rejected token and waits minutes before trying again", () => {
    const { feed } = setup();
    feed.setSymbols(["EURUSD"]);
    const first = FakeSocket.last;
    first.open();
    first.receive({ ret: 401, msg: "token invalid", cmd_id: 22003, seq_id: 1, trace: "t", data: {} });
    expect(feed.status()).toMatchObject({ connected: false, error: expect.stringContaining("ALLTICK_TOKEN") });
    vi.advanceTimersByTime(60_000);
    feed.setSymbols(["EURUSD", "GBPUSD"]);
    expect(FakeSocket.last).toBe(first);
    vi.advanceTimersByTime(5 * 60_000);
    expect(FakeSocket.last).not.toBe(first);
  });

  it("loads klines with the documented query and spaces requests by the plan's limit", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response(JSON.stringify({ ret: 200, msg: "ok", data: { kline_list: [{ timestamp: String(NOW / 1000), open_price: "1", close_price: "1.1", high_price: "1.2", low_price: "0.9" }] } }));
      }),
    );
    const { feed } = setup();
    const first = feed.history!(INSTRUMENT_MAP.XAUUSD, "15m", 600);
    const second = feed.history!(INSTRUMENT_MAP.EURUSD, "4h", 100);
    await vi.advanceTimersByTimeAsync(0);
    expect(urls).toHaveLength(1);
    expect(await first).toEqual([{ time: NOW, open: 1, high: 1.2, low: 0.9, close: 1.1 }]);
    const u = new URL(urls[0]);
    expect(u.origin + u.pathname).toBe("https://quote.example.test/quote-b-api/kline");
    expect(u.searchParams.get("token")).toBe("TOKEN-c-app");
    expect(JSON.parse(u.searchParams.get("query")!).data).toEqual({ code: "GOLD", kline_type: 3, kline_timestamp_end: 0, query_kline_num: 500, adjust_type: 0 });
    await vi.advanceTimersByTimeAsync(9_000);
    expect(urls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_100);
    await second;
    expect(urls).toHaveLength(2);
    expect(JSON.parse(new URL(urls[1]).searchParams.get("query")!).data).toMatchObject({ code: "EURUSD", kline_type: 7, query_kline_num: 100 });
  });
});

function fakeFeed(id: FeedId, supports: (s: string) => boolean, history?: () => Promise<Bar[]>, historyFallback = false) {
  const calls: string[][] = [];
  const feed: Feed = {
    id,
    live: true,
    historyFallback,
    supports: (inst) => supports(inst.id),
    setSymbols: (s) => void calls.push([...s]),
    onQuote: () => {},
    history,
    status: () => ({ id, connected: true, lastTickAt: null, error: null }),
    stop: () => {},
  };
  return { feed, calls };
}

describe("market hub with a limited feed", () => {
  it("lists the chart and open trades before the rest of the watchlist", () => {
    const fx = fakeFeed("alltick", (s) => INSTRUMENT_MAP[s].group === "forex" || s === "XAUUSD");
    const hub = new MarketHub({ feed: "live", feeds: [fx.feed] });
    hub.watch([], ["EURUSD", "GBPUSD", "AUDUSD"]);
    const stop = hub.watch(["XAUUSD", "EURJPY"]);
    expect(fx.calls.at(-1)).toEqual(["XAUUSD", "EURJPY", "USDJPY", "EURUSD", "GBPUSD", "AUDUSD"]);
    const before = fx.calls.length;
    stop();
    expect(fx.calls.length).toBe(before + 1);
    expect(fx.calls.at(-1)).toEqual(["EURUSD", "GBPUSD", "AUDUSD"]);
    hub.stop();
  });

  it("falls back to the next history source when one fails or has nothing", async () => {
    const bars = [{ time: Date.UTC(2026, 9, 7, 10), open: 1, high: 1, low: 1, close: 1 }];
    const limited = fakeFeed("alltick", () => true, async () => bars, true);
    const empty = fakeFeed("dukascopy", () => true, async () => []);
    const hub = new MarketHub({ feed: "live", feeds: [limited.feed, empty.feed] });
    expect(await hub.history("EURUSD", "1h", 10)).toEqual(bars);

    const failing = fakeFeed("dukascopy", () => true, async () => {
      throw new Error("blocked");
    });
    const hub2 = new MarketHub({ feed: "live", feeds: [limited.feed, failing.feed] });
    expect(await hub2.history("GBPUSD", "1h", 10)).toEqual(bars);
    hub.stop();
    hub2.stop();
  });
});

describe("history speed", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const bar = (close: number) => [{ time: Date.UTC(2026, 9, 7, 9), open: close, high: close, low: close, close }];
  const later = <T,>(ms: number, value: T) => () => new Promise<T>((r) => setTimeout(() => r(value), ms));

  it("asks the next source when the first is slow, and skips a failing one next time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 7, 10));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const hanging = vi.fn(later(45_000, [] as Bar[]));
    const fast = vi.fn(later(500, bar(2)));
    const duka = fakeFeed("dukascopy", () => true, hanging);
    const at = fakeFeed("alltick", () => true, fast, true);
    const hub = new MarketHub({ feed: "live", feeds: [at.feed, duka.feed] });

    const first = hub.history("EURUSD", "15m", 100);
    await vi.advanceTimersByTimeAsync(2_900);
    expect(fast).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(700);
    expect((await first)[0].close).toBe(2);
    await vi.advanceTimersByTimeAsync(45_000);
    const second = hub.history("GBPUSD", "15m", 100);
    await vi.advanceTimersByTimeAsync(600);
    expect((await second)[0].close).toBe(2);
    expect(hanging).toHaveBeenCalledTimes(1);
    hub.stop();
  });

  it("keeps a chart's history while its symbol stays watched", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 7, 10));
    const load = vi.fn(async () => bar(1));
    const duka = fakeFeed("dukascopy", () => true, load);
    const hub = new MarketHub({ feed: "live", feeds: [duka.feed] });
    hub.watch(["EURUSD"]);
    await hub.history("EURUSD", "1h", 100);
    await hub.history("GBPUSD", "1h", 100);
    vi.advanceTimersByTime(10 * 60_000);
    await hub.history("EURUSD", "1h", 100);
    expect(load).toHaveBeenCalledTimes(2);
    await hub.history("GBPUSD", "1h", 100);
    expect(load).toHaveBeenCalledTimes(3);
    hub.stop();
  });

  it("asks the source again soon for a history answer that misses days, not after half an hour", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 7, 10));
    const load = vi.fn(async () => {
      const list = bar(1);
      incompleteHistory.add(list);
      return list;
    });
    const duka = fakeFeed("dukascopy", () => true, load);
    const hub = new MarketHub({ feed: "live", feeds: [duka.feed] });
    hub.watch(["EURUSD"]);
    await hub.history("EURUSD", "1h", 100);
    await hub.history("EURUSD", "1h", 100);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(21_000);
    await hub.history("EURUSD", "1h", 100);
    expect(load).toHaveBeenCalledTimes(2);
    hub.stop();
  });

  it("answers a longer timeframe at once from a loaded shorter one, then with the full history", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 7, 10));
    const start = Date.UTC(2026, 9, 6);
    const quarter = Array.from({ length: 400 }, (_, i) => ({ time: start + i * 900_000, open: 1, high: 1 + i / 1e4, low: 0.9, close: 1 }));
    const full = [{ time: start, open: 1, high: 2, low: 0.5, close: 1.5 }];
    const load = vi.fn(async (_inst: unknown, tf: string) => (tf === "15m" ? quarter : new Promise<Bar[]>((r) => setTimeout(() => r(full), 9_000))));
    const at = fakeFeed("alltick", () => true, load as never, true);
    const hub = new MarketHub({ feed: "live", feeds: [at.feed] });
    await hub.history("EURUSD", "15m", 600);

    const quick = hub.historyQuick("EURUSD", "1h", 600);
    await vi.advanceTimersByTimeAsync(1_300);
    const preview = await quick;
    expect(preview.complete).toBe(false);
    expect(preview.bars).toHaveLength(100);
    expect(preview.bars[1]).toMatchObject({ time: start + 3_600_000, high: 1 + 7 / 1e4 });
    await vi.advanceTimersByTimeAsync(9_000);
    expect(await hub.historyQuick("EURUSD", "1h", 600)).toEqual({ bars: full, complete: true });
    expect(load).toHaveBeenCalledTimes(2);
    hub.stop();
  });

  it("sends the newest waiting AllTick request first", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 7, 10));
    const codes: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        codes.push(JSON.parse(new URL(url).searchParams.get("query")!).data.code);
        return new Response(JSON.stringify({ ret: 200, data: { kline_list: [] } }));
      }),
    );
    const { feed } = setup();
    void feed.history!(INSTRUMENT_MAP.EURUSD, "15m", 100);
    void feed.history!(INSTRUMENT_MAP.GBPUSD, "15m", 100);
    void feed.history!(INSTRUMENT_MAP.USDJPY, "15m", 100);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(codes).toEqual(["EURUSD", "USDJPY", "GBPUSD"]);
    vi.unstubAllGlobals();
  });
});
