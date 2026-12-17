import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Quote } from "@/lib/trading/math";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import { bucketStart, type Bar } from "@/lib/trading/candles";
import { createStreamdataApi, describeStreamdataError, type SymbolRow } from "@/server/trading/feeds/streamdata-api";
import { createStreamdataFeed, mapStreamdataSymbols } from "@/server/trading/feeds/streamdata";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";

const NOW = Date.UTC(2026, 9, 7, 10);
const IR = "https://api.ir.streamdata.ir";
const EN = "https://api.en.streamdata.ir";
const TFS = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const;

const row = (symbol: string, extra: Partial<SymbolRow> = {}): SymbolRow => ({
  symbol,
  market: "forex",
  exchange: "FOREX",
  description: null,
  live: { timeframes: [...TFS], ws: true, rest: true },
  history: null,
  ...extra,
});
const PLAN: SymbolRow[] = [
  row("EURUSD"),
  row("GBPUSD"),
  row("USDJPY"),
  row("XAUUSD"),
  row("DJI", { market: "index", description: "Dow Jones Industrial Average" }),
  row("NDX", { market: "index", description: "Nasdaq 100" }),
  row("SPX", { market: "index", description: "S&P 500 Index" }),
  row("BTCUSDT", { market: "crypto" }),
];

type Call = { method: string; host: string; path: string; query: URLSearchParams; auth: string | null; body: Record<string, string> | null };
type Reply = { status: number; body: unknown; headers?: Record<string, string> };

function fakeServer() {
  const calls: Call[] = [];
  let issued = 0;
  const tokens = () => {
    issued++;
    return { status: 200, body: { access_token: `access-${issued}`, token_type: "Bearer", expires_in: 900, refresh_token: `refresh-${issued}`, refresh_expires_in: 86_400 } };
  };
  const server = {
    calls,
    rows: PLAN,
    down: new Set<string>(),
    login: tokens as (c: Call) => Reply,
    refresh: tokens as (c: Call) => Reply,
    quote: (_symbol: string, _tf: string): Record<string, unknown> | null => null,
    history: (_symbol: string, _tf: string, _countback: number): Record<string, unknown>[] => [],
    override: null as ((c: Call) => Reply | null) | null,
    fetchImpl: async (url: string, init: RequestInit): Promise<Response> => {
      const u = new URL(url);
      const c: Call = {
        method: init.method ?? "GET",
        host: u.host,
        path: u.pathname,
        query: u.searchParams,
        auth: new Headers(init.headers).get("authorization"),
        body: init.body ? JSON.parse(String(init.body)) : null,
      };
      calls.push(c);
      if (server.down.has(u.host)) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
      const r =
        c.path === "/v1/auth/token"
          ? server.login(c)
          : c.path === "/v1/auth/refresh"
            ? server.refresh(c)
            : (server.override?.(c) ??
              (!c.auth?.startsWith("Bearer access-")
                ? { status: 401, body: { error: { code: "token_invalid", message: "Token invalid", request_id: "r" } } }
                : c.path === "/v1/symbols"
                  ? { status: 200, body: { count: server.rows.length, endpoints: [IR, EN], symbols: server.rows } }
                  : c.path === "/v1/quotes"
                    ? { status: 200, body: { quotes: c.query.get("symbols")!.split(",").map((s) => server.quote(s, c.query.get("tf")!) ?? { symbol: s, error: "no_data" }) } }
                    : c.path === "/v1/history"
                      ? { status: 200, body: { symbol: c.query.get("symbol"), tf: c.query.get("tf"), candles: server.history(c.query.get("symbol")!, c.query.get("tf")!, Number(c.query.get("countback"))) } }
                      : { status: 404, body: { error: { code: "not_found", message: "", request_id: "r" } } }));
      const text = JSON.stringify(r.body);
      return { status: r.status, ok: r.status >= 200 && r.status < 300, headers: new Headers(r.headers ?? {}), text: async () => text } as unknown as Response;
    },
  };
  return server;
}
const apiError = (status: number, code: string, headers?: Record<string, string>): Reply => ({ status, body: { error: { code, message: code, request_id: "r" } }, headers });

class FakeSocket {
  static all: FakeSocket[] = [];
  sent: Record<string, unknown>[] = [];
  readyState = 0;
  closed = false;
  binaryType = "blob";
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((e: { code?: number; reason?: string }) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close(code?: number) {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code });
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail() {
    this.onerror?.();
  }
  receive(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  ready() {
    this.open();
    this.receive({ op: "ready" });
    const sub = this.sent.find((m) => m.op === "subscribe") as { symbols: string[] } | undefined;
    this.receive({ op: "subscribed", tf: "1m", symbols: sub?.symbols ?? [], errors: [] });
  }
}
const lastSocket = () => FakeSocket.all.at(-1)!;
async function tick(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 50; i++) await Promise.resolve();
}
const candle = (s: string, c: number, t = NOW) => ({ s, tf: "1m", t: Math.floor(t / 1000), o: c, h: c, l: c, c, v: 1 });

function setup(server = fakeServer(), extra: Parameters<typeof createStreamdataFeed>[0] = {}) {
  const quotes: Quote[] = [];
  const feed = createStreamdataFeed({
    apiKey: "streamdata_KEY",
    endpoints: [IR, EN],
    overrides: {},
    WebSocketImpl: FakeSocket as unknown as new (url: string) => WebSocket,
    fetchImpl: server.fetchImpl,
    diagnose: null,
    gapMs: 0,
    startDelayMs: 0,
    ...extra,
  });
  feed.onQuote((q) => quotes.push(q));
  return { feed, quotes, server };
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("StreamData symbols", () => {
  it("finds every forex pair and metal by name, and the three US indices by another name or by description", () => {
    const rows = [
      row("FX:EUR/USD"),
      row("GBP_USD".replace("_", "")),
      row("FX_USDJPY"),
      row("GOLD", { market: "metal" }),
      row("US30USD", { market: "index" }),
      row("NAS-IDX", { market: "index", description: "NASDAQ 100 Index" }),
      row("ESZ6", { market: "futures", description: "E-mini S&P 500 Futures" }),
      row("US500", { market: "index" }),
      row("AUDUSD", { live: null }),
      row("BTCUSDT", { market: "crypto" }),
    ];
    const map = mapStreamdataSymbols(rows);
    expect(Object.fromEntries([...map].map(([id, r]) => [id, r.symbol]))).toEqual({
      EURUSD: "FX:EUR/USD",
      GBPUSD: "GBPUSD",
      USDJPY: "FX_USDJPY",
      XAUUSD: "GOLD",
      US30: "US30USD",
      NAS100: "NAS-IDX",
      SPX500: "US500",
    });
    expect(map.has("AUDUSD")).toBe(false);
    expect(map.has("BTCUSD")).toBe(false);
    expect(mapStreamdataSymbols([row("DOWJ.CASH"), row("DJI")], { US30: "DOWJ.CASH" }).get("US30")?.symbol).toBe("DOWJ.CASH");
  });

  it("explains error codes for the log and for the admin", () => {
    const ip = describeStreamdataError("ip_not_allowed");
    expect(ip.log).toMatch(/IP address is not registered/);
    expect(ip.fa).toMatch(/IP این سرور/);
    expect(ip.retryMs).toBe(5 * 60_000);
    expect(describeStreamdataError("invalid_credentials").log).toMatch(/STREAMDATA_API_KEY/);
  });
});

describe("StreamData REST API", () => {
  it("logs in with the API key once for callers at the same time, sends the token, and renews it a minute before it runs out", async () => {
    const server = fakeServer();
    const api = createStreamdataApi({ apiKey: "streamdata_KEY", endpoints: [IR, EN], fetchImpl: server.fetchImpl, gapMs: 0 });
    const [a, b] = await Promise.all([api.accessToken(), api.accessToken()]);
    expect([a, b]).toEqual(["access-1", "access-1"]);
    expect(server.calls.filter((c) => c.path === "/v1/auth/token")).toEqual([expect.objectContaining({ method: "POST", host: "api.ir.streamdata.ir", body: { api_key: "streamdata_KEY" } })]);
    await api.symbols();
    expect(server.calls.at(-1)).toMatchObject({ path: "/v1/symbols", auth: "Bearer access-1" });

    const seen: string[] = [];
    api.onToken((t) => seen.push(t));
    await tick(839_000);
    expect(server.calls.some((c) => c.path === "/v1/auth/refresh")).toBe(false);
    await tick(2_000);
    expect(server.calls.filter((c) => c.path === "/v1/auth/refresh")).toEqual([expect.objectContaining({ body: { refresh_token: "refresh-1" } })]);
    expect(seen).toEqual(["access-2"]);

    server.refresh = () => apiError(401, "refresh_reused");
    await tick(841_000);
    expect(seen).toEqual(["access-2", "access-3"]);
    expect(server.calls.filter((c) => c.path === "/v1/auth/token")).toHaveLength(2);
    api.stop();
  });

  it("asks the other server when one cannot be reached or answers 5xx, and keeps using the one that answered", async () => {
    const server = fakeServer();
    server.down.add("api.ir.streamdata.ir");
    const api = createStreamdataApi({ apiKey: "k", endpoints: [IR, EN], fetchImpl: server.fetchImpl, gapMs: 0 });
    const { symbols } = await api.symbols();
    expect(symbols).toHaveLength(PLAN.length);
    expect(api.endpoint()).toBe(EN);
    expect(api.wsUrl()).toBe("wss://api.en.streamdata.ir/v1/stream");
    const before = server.calls.length;
    await api.quotes(["EURUSD"], "5m");
    expect(server.calls.slice(before).map((c) => c.host)).toEqual(["api.en.streamdata.ir"]);

    server.down.clear();
    server.override = (c) => (c.host === "api.en.streamdata.ir" ? apiError(503, "service_unavailable") : null);
    await api.quotes(["EURUSD"], "5m");
    expect(api.endpoint()).toBe(IR);
    api.stop();
  });

  it("says that the server's IP is not registered, and does not ask again for five minutes", async () => {
    const server = fakeServer();
    server.login = () => apiError(403, "ip_not_allowed");
    const api = createStreamdataApi({ apiKey: "k", endpoints: [IR, EN], fetchImpl: server.fetchImpl, gapMs: 0 });
    await expect(api.accessToken()).rejects.toMatchObject({ code: "ip_not_allowed", status: 403, fa: expect.stringMatching(/IP/) });
    await expect(api.symbols()).rejects.toThrow(/not registered/);
    expect(server.calls).toHaveLength(1);
    await tick(5 * 60_000 + 1);
    server.login = () => ({ status: 200, body: { access_token: "access-9", expires_in: 900, refresh_token: "r", refresh_expires_in: 9000 } });
    expect(await api.accessToken()).toBe("access-9");
    expect(api.authError()).toBeNull();
    api.stop();
  });

  it("keeps to the plan's pace, and waits as long as a 429 says", async () => {
    const server = fakeServer();
    const api = createStreamdataApi({ apiKey: "k", endpoints: [IR], fetchImpl: server.fetchImpl });
    server.override = (c) => (c.path === "/v1/quotes" ? { status: 200, body: { quotes: [] }, headers: { "x-ratelimit-limit": "30", "x-ratelimit-remaining": "20" } } : null);
    await api.accessToken();
    const started = Date.now();
    const at: number[] = [];
    const all = Promise.all([1, 2, 3].map(() => api.quotes(["EURUSD"], "1m").then(() => at.push(Date.now() - started))));
    await tick(10_000);
    await all;
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(2_000);
    expect(at[2] - at[1]).toBeGreaterThanOrEqual(2_000);

    server.override = (c) => (c.path === "/v1/quotes" ? apiError(429, "rate_limited", { "retry-after": "30" }) : null);
    const limited = api.quotes(["EURUSD"], "1m");
    limited.catch(() => undefined);
    await tick(3_000);
    await expect(limited).rejects.toMatchObject({ code: "rate_limited", retryMs: 30_000 });
    server.override = null;
    const n = server.calls.length;
    const next = api.quotes(["EURUSD"], "1m");
    await tick(26_000);
    expect(server.calls.length).toBe(n);
    await tick(1_100);
    await next;
    expect(server.calls.length).toBe(n + 1);
    api.stop();
  });
});

describe("StreamData live prices", () => {
  it("logs in on the WebSocket, streams every forex pair, metal and index of the plan, and turns candles into quotes", async () => {
    const { feed, quotes } = setup();
    const changed = vi.fn();
    feed.onSymbolsChanged!(changed);
    expect(feed.supports(INSTRUMENT_MAP.EURUSD)).toBe(false);
    await tick();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "US30", "NAS100", "SPX500"].every((s) => feed.supports(INSTRUMENT_MAP[s]))).toBe(true);
    expect(feed.supports(INSTRUMENT_MAP.BTCUSD)).toBe(false);

    expect(FakeSocket.all).toHaveLength(1);
    const ws = lastSocket();
    expect(ws.url).toBe("wss://api.ir.streamdata.ir/v1/stream");
    feed.setSymbols(["SPX500"]);
    ws.open();
    expect(ws.sent).toEqual([{ op: "auth", token: "access-1" }]);
    ws.receive({ op: "ready" });
    expect(ws.sent[1]).toEqual({ op: "subscribe", tf: "1m", symbols: ["SPX", "EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "DJI", "NDX"] });
    ws.receive({ op: "subscribed", tf: "1m", symbols: ["SPX", "EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "DJI", "NDX"], errors: [] });
    expect(feed.status()).toMatchObject({ id: "streamdata", connected: true, error: null });

    ws.receive(candle("EURUSD", 1.08512));
    ws.receive(candle("DJI", 42150.5));
    expect(quotes).toEqual([
      { symbol: "EURUSD", bid: 1.08512, ask: 1.0852, time: NOW },
      { symbol: "US30", bid: 42150.5, ask: 42152.5, time: NOW },
    ]);
    await tick(2_000);
    ws.receive(candle("EURUSD", 1.08512));
    expect(quotes).toHaveLength(2);
    await tick(4_000);
    ws.receive(candle("EURUSD", 1.08512));
    expect(quotes.at(-1)).toEqual({ symbol: "EURUSD", bid: 1.08512, ask: 1.0852, time: NOW });
    ws.receive(candle("EURUSD", 1.0853));
    expect(quotes.at(-1)).toEqual({ symbol: "EURUSD", bid: 1.0853, ask: 1.08538, time: NOW + 6_000 });
    await tick(120_000);
    ws.receive({ op: "pong" });
    ws.receive(candle("GBPUSD", 1.27, NOW + 60_000));
    expect(quotes.at(-1)).toMatchObject({ symbol: "GBPUSD", time: NOW + 119_999 });
    feed.stop();
  });

  it("keeps the stream open with each renewed token, and pings it", async () => {
    const { feed } = setup();
    await tick();
    const ws = lastSocket();
    ws.ready();
    for (let i = 0; i < 42; i++) {
      await tick(20_000);
      ws.receive({ op: "pong" });
    }
    expect(ws.sent.filter((m) => m.op === "ping").length).toBeGreaterThanOrEqual(40);
    expect(ws.sent).toContainEqual({ op: "auth", token: "access-2" });
    expect(FakeSocket.all).toHaveLength(1);
    feed.stop();
  });

  it("replaces a silent socket, comes straight back after 4401, and waits after 4403", async () => {
    const { feed } = setup();
    await tick();
    let ws = lastSocket();
    ws.ready();
    await tick(80_000);
    expect(ws.closed).toBe(true);
    expect(feed.status().error).toMatch(/nothing on the WebSocket/);
    await tick(5_000);
    expect(FakeSocket.all).toHaveLength(2);
    ws = lastSocket();
    ws.ready();
    expect(feed.status().error).toBeNull();

    ws.close(4401);
    await tick(1_100);
    expect(FakeSocket.all).toHaveLength(3);
    lastSocket().open();
    expect(lastSocket().sent[0]).toEqual({ op: "auth", token: "access-2" });
    lastSocket().receive({ op: "ready" });

    lastSocket().close(4403);
    expect(feed.status().error).toMatch(/4403/);
    await tick(60_000);
    expect(FakeSocket.all).toHaveLength(3);
    await tick(4 * 60_000 + 1_000);
    expect(FakeSocket.all).toHaveLength(4);
    feed.stop();
  });

  it("tries the other server when the WebSocket cannot connect, with prices over REST meanwhile", async () => {
    const server = fakeServer();
    server.quote = (s, tf) => (tf === "1m" && s === "EURUSD" ? { symbol: s, tf, t: NOW, o: "1.0850", h: "1.0855", l: "1.0849", c: "1.0851", v: "10" } : null);
    const { feed, quotes } = setup(server);
    await tick();
    lastSocket().fail();
    expect(feed.status().error).toMatch(/cannot connect to api\.ir\.streamdata\.ir/);
    expect(quotes).toEqual([{ symbol: "EURUSD", bid: 1.0851, ask: 1.08518, time: NOW }]);
    server.quote = (s, tf) => (tf === "1m" && s === "EURUSD" ? { symbol: s, tf, t: NOW, o: "1.0850", h: "1.0855", l: "1.0849", c: "1.0853", v: "12" } : null);
    await tick(6_000);
    expect(quotes.at(-1)).toMatchObject({ symbol: "EURUSD", bid: 1.0853 });
    expect(feed.details().live).toBe("rest");
    await tick(2_000);
    expect(lastSocket().url).toBe("wss://api.en.streamdata.ir/v1/stream");
    feed.stop();
  });

  it("drops symbols the plan refuses, and streams only the watched ones when it allows fewer", async () => {
    const { feed } = setup();
    const changed = vi.fn();
    feed.onSymbolsChanged!(changed);
    await tick();
    feed.setSymbols(["EURUSD", "US30"]);
    const ws = lastSocket();
    ws.open();
    ws.receive({ op: "ready" });
    ws.receive({
      op: "subscribed",
      tf: "1m",
      symbols: ["EURUSD", "DJI", "GBPUSD"],
      errors: [
        { symbol: "SPX", error: "not_entitled" },
        { symbol: "NDX", error: "symbol_limit" },
        { symbol: "USDJPY", error: "symbol_limit" },
        { symbol: "XAUUSD", error: "symbol_limit" },
      ],
    });
    expect(feed.supports(INSTRUMENT_MAP.SPX500)).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(ws.sent.at(-1)).toEqual({ op: "unsubscribe", tf: "1m", symbols: ["GBPUSD"] });
    feed.setSymbols(["EURUSD", "XAUUSD"]);
    expect(ws.sent.slice(-2)).toEqual([
      { op: "unsubscribe", tf: "1m", symbols: ["DJI"] },
      { op: "subscribe", tf: "1m", symbols: ["XAUUSD"] },
    ]);
    ws.receive({ op: "removed", symbols: ["XAUUSD"], code: "symbol_removed" });
    expect(feed.supports(INSTRUMENT_MAP.XAUUSD)).toBe(false);
    feed.stop();
  });

  it("says when the server's IP is not registered, and tries again later", async () => {
    const server = fakeServer();
    server.login = () => apiError(403, "ip_not_allowed");
    const { feed } = setup(server);
    await tick();
    expect(feed.status().error).toMatch(/IP address is not registered/);
    expect(feed.details()).toMatchObject({ configured: true, live: "down", error: { fa: expect.stringMatching(/IP این سرور/) } });
    expect(FakeSocket.all).toHaveLength(0);
    server.login = () => ({ status: 200, body: { access_token: "access-1", expires_in: 900, refresh_token: "r1", refresh_expires_in: 9000 } });
    await tick(5 * 60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(feed.status().error ?? "").not.toMatch(/IP/);
    lastSocket().ready();
    expect(feed.status().error).toBeNull();
    feed.stop();
  });
});

describe("StreamData candles over REST", () => {
  it("asks for the newest candle of every timeframe once a minute and keeps it for the charts", async () => {
    const server = fakeServer();
    const asked: string[] = [];
    server.quote = (s, tf) => {
      asked.push(tf);
      return { symbol: s, tf, t: tf === "1d" ? NOW - 10 * 3_600_000 : NOW, o: "1.08", h: "1.09", l: "1.07", c: "1.085", v: "5" };
    };
    const { feed } = setup(server);
    await tick();
    lastSocket().ready();
    await tick(100);
    expect([...new Set(asked)]).toEqual([...TFS]);
    expect(server.calls.filter((c) => c.path === "/v1/quotes" && c.query.get("tf") === "15m")[0].query.get("symbols")).toBe("EURUSD,GBPUSD,USDJPY,XAUUSD,DJI,NDX,SPX");
    expect(feed.lastCandle!(INSTRUMENT_MAP.EURUSD, "15m")).toEqual({ time: NOW, open: 1.08, high: 1.09, low: 1.07, close: 1.085 });
    expect(feed.details().symbols.find((s) => s.symbol === "EURUSD")?.candles["1D"]).toMatchObject({ time: NOW - 10 * 3_600_000, close: 1.085 });

    asked.length = 0;
    await tick(55_000);
    lastSocket().receive(candle("EURUSD", 1.085));
    lastSocket().receive(candle("DJI", 42000));
    await tick(5_000);
    expect(asked.filter((tf) => tf === "5m")).toHaveLength(7);
    expect(asked.filter((tf) => tf === "1m")).toHaveLength(5);
    server.quote = () => null;
    await tick(4 * 60_000);
    expect(feed.lastCandle!(INSTRUMENT_MAP.EURUSD, "15m")).toBeNull();
    feed.stop();
  });

  it("loads chart history where the plan has it: 4-hour and daily candles from hourly ones, no more than the plan allows", async () => {
    const server = fakeServer();
    server.rows = [row("EURUSD", { history: { timeframes: ["1m", "5m", "15m", "1h"], max_countback: 500 } }), row("GBPUSD")];
    server.history = (_s, tf, countback) => {
      const step = tf === "1h" ? 3_600_000 : 900_000;
      return Array.from({ length: countback }, (_, i) => ({ t: (NOW - (countback - 1 - i) * step) / 1000, o: 1 + i / 1e4, h: 1.001 + i / 1e4, l: 0.999 + i / 1e4, c: 1 + i / 1e4, v: 1 }));
    };
    const { feed } = setup(server);
    await tick();
    expect(feed.hasHistory!(INSTRUMENT_MAP.EURUSD, "15m")).toBe(true);
    expect(feed.hasHistory!(INSTRUMENT_MAP.EURUSD, "30m")).toBe(false);
    expect(feed.hasHistory!(INSTRUMENT_MAP.EURUSD, "1D")).toBe(true);
    expect(feed.hasHistory!(INSTRUMENT_MAP.GBPUSD, "15m")).toBe(false);

    const m15 = feed.history!(INSTRUMENT_MAP.EURUSD, "15m", 100);
    await tick(10);
    const bars = await m15;
    expect(bars).toHaveLength(100);
    expect(bars.at(-1)!.time).toBe(NOW);
    expect(server.calls.at(-1)?.query.toString()).toBe("symbol=EURUSD&tf=15m&countback=101");

    const h4 = feed.history!(INSTRUMENT_MAP.EURUSD, "4h", 200);
    await tick(10);
    const four = await h4;
    expect(server.calls.at(-1)?.query.toString()).toBe("symbol=EURUSD&tf=1h&countback=500");
    expect(four.every((b) => b.time === bucketStart("4h", b.time, "forex"))).toBe(true);
    expect(four.length).toBeGreaterThan(120);
    feed.stop();
  });
});

describe("the market hub with StreamData", () => {
  function fakeFeed(id: Feed["id"], symbols: string[], extra: Partial<Feed> = {}) {
    let emit: (q: Quote) => void = () => {};
    let changed: () => void = () => {};
    const calls: string[][] = [];
    const supported = new Set(symbols);
    const feed: Feed = {
      id,
      live: true,
      supports: (inst) => supported.has(inst.id),
      setSymbols: (list) => void calls.push([...list]),
      onQuote: (l) => void (emit = l),
      onSymbolsChanged: (l) => void (changed = l),
      status: () => ({ id, connected: true, lastTickAt: null, error: null }),
      stop: () => {},
      ...extra,
    };
    return { feed, calls, supported, change: () => changed(), emit: (symbol: string, bid: number) => emit({ symbol, bid, ask: bid + 0.0001, time: Date.now() }) };
  }

  it("hands symbols to StreamData as soon as it learns its plan", () => {
    const sd = fakeFeed("streamdata", []);
    const backup = fakeFeed("dukascopy", ["EURUSD", "US30"]);
    const hub = new MarketHub({ feed: "live", feeds: [sd.feed, backup.feed] });
    hub.watch(["EURUSD", "US30"]);
    expect(sd.calls.at(-1) ?? []).toEqual([]);
    sd.supported.add("EURUSD").add("US30");
    sd.change();
    expect(sd.calls.at(-1)).toEqual(["EURUSD", "US30"]);
    sd.emit("EURUSD", 1.085);
    backup.emit("EURUSD", 1.0849);
    expect(hub.quote("EURUSD")?.bid).toBe(1.085);
    hub.stop();
  });

  it("draws the pricing source's own forming candle on the chart where it starts where the chart's does", async () => {
    const history: Bar[] = [0, 1, 2].map((i) => ({ time: NOW - (2 - i) * 900_000, open: 1.08, high: 1.081, low: 1.079, close: 1.0805 }));
    const forming = { time: NOW, open: 1.0806, high: 1.0821, low: 1.0801, close: 1.0818 };
    const sd = fakeFeed("streamdata", ["EURUSD"], {
      lastCandle: (_inst, tf) => (tf === "15m" ? forming : tf === "4h" ? { ...forming, time: Date.UTC(2026, 9, 7, 8) } : null),
    });
    const backup = fakeFeed("dukascopy", ["EURUSD"], { history: async () => history.map((b) => ({ ...b })) });
    const hub = new MarketHub({ feed: "live", feeds: [sd.feed, backup.feed] });
    hub.watch(["EURUSD"]);
    sd.emit("EURUSD", 1.0818);
    const bars = await hub.history("EURUSD", "15m", 100);
    expect(bars.at(-1)).toMatchObject({ time: NOW, open: 1.0806, high: 1.0821, low: 1.0801, close: 1.0818 });
    expect(bars.slice(0, -1)).toEqual(history.slice(0, -1));
    const h4 = await hub.history("EURUSD", "4h", 100);
    expect(h4.some((b) => b.time === Date.UTC(2026, 9, 7, 8))).toBe(false);
    hub.stop();
  });
});
