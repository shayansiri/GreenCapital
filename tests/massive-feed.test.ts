import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import type { Quote } from "@/lib/trading/math";
import { createMassiveFeed, massivePair, parseMassiveFrame } from "@/server/trading/feeds/massive";
import type { Feed, FeedId } from "@/server/trading/feeds/types";
import { FAILOVER_MS, MarketHub } from "@/server/trading/market";

const OPEN = Date.UTC(2026, 9, 7, 10);
const CLOSED = Date.UTC(2026, 9, 10, 12);

class FakeSocket {
  static last: FakeSocket;
  sent: unknown[] = [];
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
  receive(...events: unknown[]) {
    this.onmessage?.({ data: JSON.stringify(events) });
  }
}

function setup(channel: "C" | "CAS" = "C") {
  let now = OPEN;
  const quotes: Quote[] = [];
  const feed = createMassiveFeed({
    url: "wss://example.test/forex",
    apiKey: "KEY",
    channel,
    WebSocketImpl: FakeSocket as unknown as new (url: string) => WebSocket,
    now: () => now,
    detectAfterMs: 3000,
  });
  feed.onQuote((q) => quotes.push(q));
  return { feed, quotes, setNow: (t: number) => (now = t), advance: (ms: number) => (now += ms) };
}

describe("Massive forex feed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reads quotes, one-second bars and status replies", () => {
    expect(
      parseMassiveFrame(
        JSON.stringify([
          { ev: "status", status: "auth_success", message: "authenticated" },
          { ev: "C", p: "EUR/USD", x: 48, a: 1.08501, b: 1.08493, t: 1700000000123 },
          { ev: "CAS", pair: "USD/JPY", o: 150.1, c: 150.12, h: 150.13, l: 150.09, v: 20, s: 1700000000000, e: 1700000001000 },
          { ev: "C", p: "EUR/USD", a: "x" },
          { ev: "XQ" },
        ]),
      ),
    ).toEqual([
      { kind: "status", status: "auth_success", message: "authenticated" },
      { kind: "quote", pair: "EUR/USD", bid: 1.08493, ask: 1.08501, time: 1700000000123 },
      { kind: "bar", pair: "USD/JPY", close: 150.12, time: 1700000001000 },
    ]);
    expect(parseMassiveFrame("not json")).toEqual([]);
  });

  it("covers forex pairs and spot metals only", () => {
    expect(massivePair(INSTRUMENT_MAP.EURUSD)).toBe("EUR/USD");
    expect(massivePair(INSTRUMENT_MAP.XAUUSD)).toBe("XAU/USD");
    expect(massivePair(INSTRUMENT_MAP.NAS100)).toBeNull();
    expect(massivePair(INSTRUMENT_MAP.USOIL)).toBeNull();
    expect(massivePair(INSTRUMENT_MAP.BTCUSD)).toBeNull();
  });

  it("authenticates, subscribes to quotes and passes on every tick", () => {
    const { feed, quotes } = setup();
    feed.setSymbols(["EURUSD", "XAUUSD", "NAS100"]);
    const ws = FakeSocket.last;
    expect(ws.url).toBe("wss://example.test/forex");
    ws.open();
    expect(ws.sent).toEqual([{ action: "auth", params: "KEY" }]);
    ws.receive({ ev: "status", status: "connected", message: "Connected Successfully" });
    ws.receive({ ev: "status", status: "auth_success", message: "authenticated" });
    expect(ws.sent[1]).toEqual({ action: "subscribe", params: "C.EUR-USD,C.XAU-USD" });
    expect(feed.status().connected).toBe(true);

    ws.receive({ ev: "C", p: "EUR/USD", a: 1.08501, b: 1.08493, t: OPEN - 50 }, { ev: "C", p: "EUR/USD", a: 1.08502, b: 1.08494, t: OPEN - 20 });
    ws.receive({ ev: "C", p: "GBP/USD", a: 1.27, b: 1.26, t: OPEN });
    expect(quotes).toEqual([
      { symbol: "EURUSD", bid: 1.08493, ask: 1.08501, time: OPEN - 50 },
      { symbol: "EURUSD", bid: 1.08494, ask: 1.08502, time: OPEN - 20 },
    ]);

    feed.setSymbols(["GBPUSD", "XAUUSD"]);
    expect(ws.sent.slice(2)).toEqual([
      { action: "unsubscribe", params: "C.EUR-USD" },
      { action: "subscribe", params: "C.GBP-USD" },
    ]);
  });

  it("tries the other spelling of the pairs when nothing arrives while markets are open", () => {
    const { feed, quotes, advance, setNow } = setup();
    feed.setSymbols(["EURUSD"]);
    const ws = FakeSocket.last;
    ws.open();
    ws.receive({ ev: "status", status: "auth_success", message: "authenticated" });
    advance(3500);
    vi.advanceTimersByTime(1000);
    expect(ws.sent.slice(2)).toEqual([
      { action: "unsubscribe", params: "C.EUR-USD" },
      { action: "subscribe", params: "C.EUR/USD" },
    ]);
    ws.receive({ ev: "C", p: "EUR/USD", a: 1.1, b: 1.0999, t: OPEN });
    expect(quotes).toHaveLength(1);
    advance(60_000);
    vi.advanceTimersByTime(5000);
    expect(ws.sent).toHaveLength(4);

    const closed = setup();
    closed.feed.setSymbols(["EURUSD"]);
    closed.setNow(CLOSED);
    FakeSocket.last.open();
    FakeSocket.last.receive({ ev: "status", status: "auth_success", message: "authenticated" });
    closed.advance(60_000);
    vi.advanceTimersByTime(5000);
    expect(FakeSocket.last.sent).toHaveLength(2);
    setNow(OPEN);
  });

  it("reports a rejected key and retries only after a long pause", () => {
    const { feed } = setup();
    feed.setSymbols(["EURUSD"]);
    const first = FakeSocket.last;
    first.open();
    first.receive({ ev: "status", status: "auth_failed", message: "authentication failed" });
    expect(feed.status()).toMatchObject({ connected: false, error: "Massive: authentication failed" });
    vi.advanceTimersByTime(60_000);
    feed.setSymbols(["EURUSD", "GBPUSD"]);
    expect(FakeSocket.last).toBe(first);
    vi.advanceTimersByTime(5 * 60_000);
    expect(FakeSocket.last).not.toBe(first);
  });

  it("turns one-second bars into quotes around the close with the usual spread", () => {
    const { feed, quotes } = setup("CAS");
    feed.setSymbols(["USDJPY"]);
    const ws = FakeSocket.last;
    ws.open();
    ws.receive({ ev: "status", status: "auth_success", message: "authenticated" });
    expect(ws.sent[1]).toEqual({ action: "subscribe", params: "CAS.USD-JPY" });
    ws.receive({ ev: "CAS", pair: "USD/JPY", o: 150.1, c: 150.12, h: 150.13, l: 150.09, v: 20, s: OPEN - 2000, e: OPEN - 1000 });
    const spread = INSTRUMENT_MAP.USDJPY.sim.spread;
    expect(quotes).toEqual([{ symbol: "USDJPY", bid: Number((150.12 - spread / 2).toFixed(3)), ask: Number((150.12 + spread / 2).toFixed(3)), time: OPEN - 1000 }]);
  });
});

function fakeFeed(id: FeedId, supports: (s: string) => boolean) {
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
  };
  return { feed, calls, emit: (q: Quote) => listeners.forEach((l) => l(q)) };
}

describe("market hub failover", () => {
  afterEach(() => vi.useRealTimers());

  it("uses Massive while it streams and falls back to Dukascopy when it goes quiet", () => {
    vi.useFakeTimers();
    vi.setSystemTime(OPEN);
    const massive = fakeFeed("massive", (s) => s === "EURUSD");
    const duka = fakeFeed("dukascopy", () => true);
    const hub = new MarketHub({ feed: "live", feeds: [massive.feed, duka.feed] });
    hub.watch(["EURUSD"]);
    expect(massive.calls.at(-1)).toEqual(["EURUSD"]);
    expect(duka.calls.at(-1)).toEqual(["EURUSD"]);

    massive.emit({ symbol: "EURUSD", bid: 1.1, ask: 1.1001, time: OPEN });
    duka.emit({ symbol: "EURUSD", bid: 1.2, ask: 1.2001, time: OPEN + 1 });
    expect(hub.quote("EURUSD")?.bid).toBe(1.1);

    vi.advanceTimersByTime(5000);
    expect(duka.calls.at(-1)).toEqual([]);
    expect(massive.calls.at(-1)).toEqual(["EURUSD"]);

    vi.advanceTimersByTime(FAILOVER_MS);
    expect(duka.calls.at(-1)).toEqual(["EURUSD"]);
    duka.emit({ symbol: "EURUSD", bid: 1.2, ask: 1.2001, time: Date.now() });
    expect(hub.quote("EURUSD")?.bid).toBe(1.2);
    hub.stop();
  });
});
