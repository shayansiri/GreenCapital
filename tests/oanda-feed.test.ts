import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import type { Quote } from "@/lib/trading/math";
import { createOandaFeed, oandaName, parseOandaCandles, parseStreamLine } from "@/server/trading/feeds/oanda";
import { historyCount } from "@/lib/trading/candles";

const NOW = Date.UTC(2026, 9, 7, 10);
const sec = (ms: number) => (ms / 1000).toFixed(9);

function fakeOanda(status = 200, instruments?: string[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const streams: { url: string; signal: AbortSignal; write: (obj: unknown) => void; raw: (text: string) => void }[] = [];
  const enc = new TextEncoder();
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    if (status !== 200) return new Response(JSON.stringify({ errorMessage: "Insufficient authorization to perform request." }), { status });
    if (url.endsWith("/v3/accounts")) return Response.json({ accounts: [{ id: "101-004-1234567-001", tags: [] }] });
    if (url.includes("/pricing/stream")) {
      let ctl!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c) });
      init.signal?.addEventListener("abort", () => {
        try {
          ctl.error(new DOMException("aborted", "AbortError"));
        } catch {
        }
      });
      streams.push({ url, signal: init.signal!, write: (obj) => ctl.enqueue(enc.encode(JSON.stringify(obj) + "\n")), raw: (text) => ctl.enqueue(enc.encode(text)) });
      return new Response(body);
    }
    if (url.includes("/candles")) {
      return Response.json({
        instrument: "XAU_USD",
        granularity: "H4",
        candles: [
          { complete: true, volume: 10, time: sec(NOW - 4 * 3_600_000), bid: { o: "2650.10", h: "2655.00", l: "2648.00", c: "2652.50" } },
          { complete: false, volume: 3, time: sec(NOW), bid: { o: "2652.50", h: "2653.00", l: "2651.00", c: "2652.80" } },
        ],
      });
    }
    if (instruments && url.endsWith("/instruments")) return Response.json({ instruments: instruments.map((name) => ({ name })) });
    return new Response("{}", { status: 404 });
  };
  return { calls, streams, fetchImpl };
}

const price = (instrument: string, bid: string, ask: string, t: number) => ({
  type: "PRICE",
  instrument,
  time: sec(t),
  tradeable: true,
  bids: [{ price: bid, liquidity: 1000000 }],
  asks: [{ price: ask, liquidity: 1000000 }],
  closeoutBid: bid,
  closeoutAsk: ask,
});

function setup(status = 200, instruments?: string[]) {
  const fake = fakeOanda(status, instruments);
  const quotes: Quote[] = [];
  const feed = createOandaFeed({
    token: "TOKEN",
    apiUrl: "https://api.example.test",
    streamUrl: "https://stream.example.test",
    codes: {},
    fetchImpl: fake.fetchImpl,
  });
  feed.onQuote((q) => quotes.push(q));
  return { ...fake, feed, quotes };
}

describe("OANDA feed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("names instruments the way OANDA does", () => {
    expect(oandaName(INSTRUMENT_MAP.EURUSD)).toBe("EUR_USD");
    expect(oandaName(INSTRUMENT_MAP.XAUUSD)).toBe("XAU_USD");
    expect(oandaName(INSTRUMENT_MAP.USOIL)).toBe("WTICO_USD");
    expect(oandaName(INSTRUMENT_MAP.GER40)).toBe("DE30_EUR");
    expect(oandaName(INSTRUMENT_MAP.NAS100)).toBe("NAS100_USD");
    expect(oandaName(INSTRUMENT_MAP.BTCUSD)).toBeNull();
    expect(oandaName(INSTRUMENT_MAP.JPN225, { JPN225: "JP225Y_JPY" })).toBe("JP225Y_JPY");
  });

  it("reads prices, heartbeats and candles", () => {
    expect(parseStreamLine(JSON.stringify(price("EUR_USD", "1.08493", "1.08501", NOW)))).toEqual({ kind: "price", instrument: "EUR_USD", bid: 1.08493, ask: 1.08501, time: NOW });
    expect(parseStreamLine(JSON.stringify({ type: "HEARTBEAT", time: sec(NOW) }))).toEqual({ kind: "heartbeat" });
    expect(parseStreamLine(JSON.stringify({ ...price("EUR_USD", "1.1", "1.1001", 0), time: "2026-10-07T10:00:00.123456789Z" }))).toMatchObject({ time: NOW + 123 });
    expect(parseStreamLine("{not json")).toBeNull();
    expect(parseStreamLine(JSON.stringify({ type: "PRICE", instrument: "EUR_USD", bids: [], asks: [] }))).toBeNull();
    expect(parseOandaCandles({ candles: [{ time: sec(NOW), bid: { o: "1", h: "2", l: "0.5", c: "1.5" } }, { time: sec(NOW - 60_000), mid: { o: "1", h: "1", l: "1", c: "1" } }] })).toEqual([
      { time: NOW - 60_000, open: 1, high: 1, low: 1, close: 1 },
      { time: NOW, open: 1, high: 2, low: 0.5, close: 1.5 },
    ]);
  });

  it("finds the account, streams the watched instruments and passes on every price", async () => {
    const { feed, quotes, calls, streams } = setup();
    feed.setSymbols(["EURUSD", "XAUUSD", "BTCUSD"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[0].url).toBe("https://api.example.test/v3/accounts");
    expect(calls[0].headers).toMatchObject({ Authorization: "Bearer TOKEN", "Accept-Datetime-Format": "UNIX" });
    expect(streams[0].url).toBe("https://stream.example.test/v3/accounts/101-004-1234567-001/pricing/stream?instruments=EUR_USD%2CXAU_USD&snapshot=true");
    feed.setSymbols(["XAUUSD", "EURUSD"]);
    await vi.advanceTimersByTimeAsync(600);
    expect(streams).toHaveLength(1);
    expect(streams[0].signal.aborted).toBe(false);

    streams[0].write(price("EUR_USD", "1.08493", "1.08501", NOW - 30));
    streams[0].write({ type: "HEARTBEAT", time: sec(NOW) });
    const line = JSON.stringify(price("XAU_USD", "2650.10", "2650.40", NOW - 10)) + "\n";
    streams[0].raw(line.slice(0, 25));
    streams[0].raw(line.slice(25));
    await vi.advanceTimersByTimeAsync(0);
    expect(quotes).toEqual([
      { symbol: "EURUSD", bid: 1.08493, ask: 1.08501, time: NOW - 30 },
      { symbol: "XAUUSD", bid: 2650.1, ask: 2650.4, time: NOW - 10 },
    ]);
    expect(feed.status()).toMatchObject({ connected: true, error: null });
    feed.stop();
  });

  it("reopens the stream when the watched instruments change", async () => {
    const { feed, quotes, calls, streams } = setup();
    feed.setSymbols(["EURUSD"]);
    await vi.advanceTimersByTimeAsync(0);
    feed.setSymbols(["EURUSD", "GBPUSD"]);
    feed.setSymbols(["EURUSD", "USDJPY"]);
    await vi.advanceTimersByTimeAsync(600);
    expect(streams[0].signal.aborted).toBe(true);
    expect(streams).toHaveLength(2);
    expect(streams[1].url).toContain("instruments=EUR_USD%2CUSD_JPY");
    expect(calls.filter((c) => c.url.endsWith("/v3/accounts"))).toHaveLength(1);
    streams[1].write(price("USD_JPY", "149.990", "150.000", NOW));
    await vi.advanceTimersByTimeAsync(0);
    expect(quotes.at(-1)).toMatchObject({ symbol: "USDJPY", bid: 149.99 });
    feed.stop();
  });

  it("streams every instrument of the account once, so watching more never reopens it", async () => {
    const { feed, quotes, streams } = setup(200, ["EUR_USD", "GBP_USD", "USD_JPY", "XAU_USD", "WTICO_USD"]);
    feed.setSymbols(["EURUSD"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(streams).toHaveLength(1);
    expect(streams[0].url).toContain("instruments=EUR_USD%2CGBP_USD%2CUSD_JPY%2CWTICO_USD%2CXAU_USD&");
    feed.setSymbols(["EURUSD", "GBPUSD", "XAUUSD"]);
    feed.setSymbols(["USDJPY"]);
    await vi.advanceTimersByTimeAsync(600);
    expect(streams).toHaveLength(1);
    expect(streams[0].signal.aborted).toBe(false);
    streams[0].write(price("GBP_USD", "1.26960", "1.26970", NOW));
    await vi.advanceTimersByTimeAsync(0);
    expect(quotes.at(-1)).toMatchObject({ symbol: "GBPUSD" });
    feed.setSymbols([]);
    await vi.advanceTimersByTimeAsync(600);
    expect(streams[0].signal.aborted).toBe(true);
    feed.setSymbols(["XAUUSD"]);
    await vi.advanceTimersByTimeAsync(600);
    expect(streams).toHaveLength(2);
    feed.stop();
  });

  it("reconnects when the stream goes silent", async () => {
    const { feed, streams } = setup();
    feed.setSymbols(["EURUSD"]);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(21_000);
    expect(streams[0].signal.aborted).toBe(true);
    expect(streams).toHaveLength(2);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("no prices or heartbeats"));
    feed.stop();
  });

  it("reports a rejected token and waits minutes before trying again", async () => {
    const { feed, calls } = setup(401);
    feed.setSymbols(["EURUSD"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(feed.status()).toMatchObject({ connected: false, error: expect.stringContaining("OANDA_TOKEN") });
    const tries = calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    feed.setSymbols(["EURUSD", "GBPUSD"]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls.length).toBe(tries);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(calls.length).toBeGreaterThan(tries);
    feed.stop();
  });

  it("asks for at most two candle histories at a time, so a burst of charts reuses its connections", async () => {
    let inFlight = 0;
    let most = 0;
    const feed = createOandaFeed({
      token: "TOKEN",
      apiUrl: "https://api.example.test",
      streamUrl: "https://stream.example.test",
      codes: {},
      fetchImpl: async () => {
        inFlight++;
        most = Math.max(most, inFlight);
        for (let i = 0; i < 10; i++) await Promise.resolve();
        inFlight--;
        return Response.json({ candles: [{ time: sec(NOW), bid: { o: "1.1", h: "1.1", l: "1.1", c: "1.1" } }] });
      },
    });
    const symbols = ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "US30", "AUDUSD"];
    const all = await Promise.all(symbols.map((s) => feed.history!(INSTRUMENT_MAP[s], "15m", 600)));
    expect(all.every((bars) => bars.length === 1)).toBe(true);
    expect(most).toBe(2);
  });

  it("loads candles of bid prices", async () => {
    const { feed, calls } = setup();
    const bars = await feed.history!(INSTRUMENT_MAP.XAUUSD, "4h", 600);
    expect(calls[0].url).toBe("https://api.example.test/v3/instruments/XAU_USD/candles?price=B&granularity=H4&count=600");
    expect(bars).toEqual([
      { time: NOW - 4 * 3_600_000, open: 2650.1, high: 2655, low: 2648, close: 2652.5 },
      { time: NOW, open: 2652.5, high: 2653, low: 2651, close: 2652.8 },
    ]);
  });

  it("pages back in time for a week of one-minute candles (5000 a request)", async () => {
    const urls: string[] = [];
    const minute = 60_000;
    const last = Math.floor(NOW / minute) * minute;
    const feed = createOandaFeed({
      token: "TOKEN",
      apiUrl: "https://api.example.test",
      streamUrl: "https://stream.example.test",
      codes: {},
      fetchImpl: async (url) => {
        urls.push(url);
        const q = new URL(url).searchParams;
        const count = Number(q.get("count"));
        const end = q.has("to") ? Number(q.get("to")) * 1000 : last;
        const candles = Array.from({ length: count }, (_, i) => end - (count - 1 - i) * minute).map((t) => ({ time: sec(t), bid: { o: "1.1", h: "1.2", l: "1.0", c: "1.15" } }));
        return Response.json({ candles });
      },
    });
    const bars = await feed.history!(INSTRUMENT_MAP.EURUSD, "1m", historyCount("1m"));
    expect(bars).toHaveLength(10_081);
    expect(bars[0].time).toBe(last - 7 * 24 * 60 * minute);
    expect(bars.at(-1)!.time).toBe(last);
    expect(bars.every((b, i) => i === 0 || b.time - bars[i - 1].time === minute)).toBe(true);
    expect(urls).toHaveLength(3);
    expect(urls.map((u) => new URL(u).searchParams.get("count"))).toEqual(["5000", "5000", "83"]);
    expect(new URL(urls[1]).searchParams.get("to")).toBe(String((last - 4999 * minute) / 1000));
  });
});
