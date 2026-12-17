import { ALL_INSTRUMENTS, type Instrument } from "@/lib/trading/instruments";
import type { Bar, Timeframe } from "@/lib/trading/candles";
import type { Quote } from "@/lib/trading/math";
import { tradingConfig as cfg } from "../config";
import { describeNetError, pooledMarketFetch, reachHint } from "../net";
import { parseCodeOverrides, UpstreamError, type Feed, type FeedStatus } from "./types";

const NAMED: Record<string, string> = {
  XAUUSD: "XAU_USD",
  XAGUSD: "XAG_USD",
  XAUEUR: "XAU_EUR",
  XAUXAG: "XAU_XAG",
  XPTUSD: "XPT_USD",
  XCUUSD: "XCU_USD",
  SUGARUSD: "SUGAR_USD",
  WHEATUSD: "WHEAT_USD",
  USOIL: "WTICO_USD",
  UKOIL: "BCO_USD",
  US30: "US30_USD",
  NAS100: "NAS100_USD",
  SPX500: "SPX500_USD",
  GER40: "DE30_EUR",
  UK100: "UK100_GBP",
  JPN225: "JP225_USD",
};

export function oandaName(inst: Instrument, overrides: Record<string, string> = {}): string | null {
  if (overrides[inst.id]) return overrides[inst.id];
  if (NAMED[inst.id]) return NAMED[inst.id];
  if (inst.group === "forex" && /^[A-Z]{6}$/.test(inst.id)) return `${inst.id.slice(0, 3)}_${inst.id.slice(3)}`;
  return null;
}

const GRANULARITY: Record<Timeframe, string> = { "1m": "M1", "5m": "M5", "15m": "M15", "30m": "M30", "1h": "H1", "4h": "H4", "1D": "D" };

function toMs(t: unknown): number {
  if (typeof t === "number") return Math.round(t * 1000);
  if (typeof t !== "string") return NaN;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 1000);
  return Date.parse(t.replace(/(\.\d{3})\d+/, "$1"));
}

export type StreamLine = { kind: "price"; instrument: string; bid: number; ask: number; time: number } | { kind: "heartbeat" };

export function parseStreamLine(line: string): StreamLine | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (m?.type === "HEARTBEAT") return { kind: "heartbeat" };
  if (m?.type !== "PRICE" || typeof m.instrument !== "string") return null;
  const bids = m.bids as { price?: string }[] | undefined;
  const asks = m.asks as { price?: string }[] | undefined;
  const bid = Number(bids?.[0]?.price ?? m.closeoutBid);
  const ask = Number(asks?.[0]?.price ?? m.closeoutAsk);
  const time = toMs(m.time);
  if (!(bid > 0) || !(ask > 0) || !Number.isFinite(time)) return null;
  return { kind: "price", instrument: m.instrument, bid, ask: Math.max(ask, bid), time };
}

export function parseOandaCandles(body: unknown): Bar[] {
  const list = (body as { candles?: { time?: unknown; bid?: Record<string, string>; mid?: Record<string, string> }[] } | null)?.candles;
  if (!Array.isArray(list)) throw new UpstreamError("OANDA: invalid candles reply");
  return list
    .map((c) => {
      const p = c.bid ?? c.mid ?? {};
      return { time: toMs(c.time), open: Number(p.o), high: Number(p.h), low: Number(p.l), close: Number(p.c) };
    })
    .filter((b) => Number.isFinite(b.time) && b.open > 0 && b.close > 0)
    .sort((a, b) => a.time - b.time);
}

const HOSTS = {
  practice: { api: "https://api-fxpractice.oanda.com", stream: "https://stream-fxpractice.oanda.com" },
  live: { api: "https://api-fxtrade.oanda.com", stream: "https://stream-fxtrade.oanda.com" },
};
const RESTART_DELAY_MS = 500;
const SILENCE_MS = 20_000;
const TOKEN_RETRY_MS = 5 * 60_000;
const MAX_REST_AT_ONCE = 2;
const MAX_CANDLES = 5000;

export type OandaFeedOptions = {
  token?: string;
  accountId?: string;
  env?: "practice" | "live";
  apiUrl?: string;
  streamUrl?: string;
  codes?: Record<string, string>;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
};

export function createOandaFeed(opts: OandaFeedOptions = {}): Feed {
  const token = opts.token ?? cfg.oandaToken;
  const hosts = HOSTS[opts.env ?? cfg.oandaEnv];
  const apiUrl = (opts.apiUrl ?? (cfg.oandaApiUrl || hosts.api)).replace(/\/$/, "");
  const streamUrl = (opts.streamUrl ?? (cfg.oandaStreamUrl || hosts.stream)).replace(/\/$/, "");
  const overrides = opts.codes ?? parseCodeOverrides(cfg.oandaCodes);
  const doFetch = opts.fetchImpl ?? pooledMarketFetch(MAX_REST_AT_ONCE);
  let accountId = opts.accountId ?? cfg.oandaAccountId;
  const headers = { Authorization: `Bearer ${token}`, "Accept-Datetime-Format": "UNIX" };

  const byName = new Map<string, Instrument>();
  for (const inst of ALL_INSTRUMENTS) {
    const name = oandaName(inst, overrides);
    if (name) byName.set(name, inst);
  }
  const listeners: ((q: Quote) => void)[] = [];
  let watched: string[] = [];
  let available: Set<string> | null = null;
  const allNames = [...byName.keys()].sort();

  const streamList = () => (watched.length === 0 ? "" : available ? allNames.filter((n) => available!.has(n)).join(",") : watched.join(","));
  type Stream = { list: string; ctrl: AbortController; stopReason: "restart" | "idle" | "silent" | "stop" | null };
  let current: Stream | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let backoff = 1000;
  let connected = false;
  let everConnected = false;
  let lastTickAt: number | null = null;
  let error: string | null = null;
  let lastLogged = "";
  let stopped = false;
  let restBusy = 0;
  const restQueue: (() => void)[] = [];

  async function restSlot<T>(fn: () => Promise<T>): Promise<T> {
    while (restBusy >= MAX_REST_AT_ONCE) await new Promise<void>((go) => restQueue.push(go));
    restBusy++;
    try {
      return await fn();
    } finally {
      restBusy--;
      restQueue.shift()?.();
    }
  }

  function fail(message: string) {
    error = message;
    if (message !== lastLogged) {
      lastLogged = message;
      console.warn(`[market] ${message}${everConnected ? "" : reachHint(message)}`);
    }
  }

  async function replyError(res: Response): Promise<UpstreamError> {
    let detail = "";
    try {
      detail = String(((await res.json()) as { errorMessage?: string }).errorMessage ?? "");
    } catch {
    }
    if (res.status === 401) return new UpstreamError("OANDA: token rejected (check OANDA_TOKEN, and OANDA_ENV=live for a real account's token)", 401);
    if (res.status === 403) return new UpstreamError("OANDA: the token cannot use this account (check OANDA_ACCOUNT_ID)", 403);
    return new UpstreamError(`OANDA: HTTP ${res.status}${detail ? ` ${detail}` : ""}`, res.status);
  }

  function netError(url: string, e: unknown): Error {
    if (e instanceof UpstreamError) return e;
    return new UpstreamError(describeNetError(url, e, cfg.upstreamTimeoutMs));
  }

  async function open(url: string, ctrl: AbortController): Promise<Response> {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, cfg.upstreamTimeoutMs);
    try {
      return await doFetch(url, { headers, signal: ctrl.signal });
    } catch (e) {
      throw timedOut ? new UpstreamError(`${new URL(url).host}: timeout after ${cfg.upstreamTimeoutMs} ms`) : netError(url, e);
    } finally {
      clearTimeout(timer);
    }
  }

  async function account(ctrl: AbortController): Promise<string> {
    if (accountId) return accountId;
    const res = await restSlot(() => open(`${apiUrl}/v3/accounts`, ctrl));
    if (!res.ok) throw await replyError(res);
    const id = ((await res.json()) as { accounts?: { id?: string }[] }).accounts?.[0]?.id;
    if (!id) throw new UpstreamError("OANDA: this token has no accounts");
    accountId = id;
    return id;
  }

  function onLine(line: string) {
    const ev = parseStreamLine(line);
    if (!ev || ev.kind !== "price") return;
    const inst = byName.get(ev.instrument);
    if (!inst) return;
    const q: Quote = { symbol: inst.id, bid: ev.bid, ask: ev.ask, time: Math.min(ev.time, Date.now()) };
    lastTickAt = q.time;
    for (const l of listeners) l(q);
  }

  async function loadAvailable(id: string, ctrl: AbortController) {
    if (available) return;
    try {
      const res = await restSlot(() => open(`${apiUrl}/v3/accounts/${encodeURIComponent(id)}/instruments`, ctrl));
      if (!res.ok) return;
      const names = ((await res.json()) as { instruments?: { name?: string }[] }).instruments?.map((i) => i.name).filter((n): n is string => Boolean(n));
      if (names?.length) available = new Set(names);
    } catch {
    }
  }

  async function run() {
    if (stopped || current || !token || !streamList()) return;
    const me: Stream = { list: streamList(), ctrl: new AbortController(), stopReason: null };
    current = me;
    let silence: ReturnType<typeof setTimeout> | null = null;
    const quiet = () => {
      if (silence) clearTimeout(silence);
      silence = setTimeout(() => {
        me.stopReason = "silent";
        me.ctrl.abort();
      }, SILENCE_MS);
    };
    try {
      const id = await account(me.ctrl);
      await loadAvailable(id, me.ctrl);
      me.list = streamList();
      const q = new URLSearchParams({ instruments: me.list, snapshot: "true" });
      const res = await open(`${streamUrl}/v3/accounts/${encodeURIComponent(id)}/pricing/stream?${q}`, me.ctrl);
      if (!res.ok || !res.body) throw await replyError(res);
      connected = true;
      everConnected = true;
      error = null;
      lastLogged = "";
      backoff = 1000;
      quiet();
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        quiet();
        buf += decoder.decode(value, { stream: true });
        for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line) onLine(line);
        }
      }
      if (!me.stopReason) fail("OANDA: the price stream ended");
    } catch (e) {
      if (!me.stopReason) {
        fail((e as Error).message);
        if (e instanceof UpstreamError && e.status === 401) backoff = TOKEN_RETRY_MS;
      } else if (me.stopReason === "silent") fail("OANDA: no prices or heartbeats for 20 s; reconnecting");
    } finally {
      if (silence) clearTimeout(silence);
      connected = false;
      current = null;
      if (me.stopReason === "restart") void run();
      else if (me.stopReason !== "idle" && me.stopReason !== "stop") scheduleReconnect(me.stopReason === "silent");
    }
  }

  function scheduleReconnect(soon = false) {
    if (stopped || reconnectTimer || watched.length === 0) return;
    reconnectTimer = setTimeout(
      () => {
        reconnectTimer = null;
        void run();
      },
      soon ? 1000 : backoff,
    );
    if (!soon) backoff = Math.min(Math.max(backoff * 2, 1000), TOKEN_RETRY_MS);
  }

  function scheduleRestart() {
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      restartTimer = null;
      const list = streamList();
      if (!current) {
        if (!reconnectTimer) void run();
      } else if (current.list !== list) {
        current.stopReason = list ? "restart" : "idle";
        current.ctrl.abort();
      }
    }, RESTART_DELAY_MS);
  }

  return {
    id: "oanda",
    live: true,
    primary: true,
    supports: (inst) => oandaName(inst, overrides) !== null,
    setSymbols(list) {
      const names = list.map((s) => ALL_INSTRUMENTS.find((i) => i.id === s)).map((i) => (i ? oandaName(i, overrides) : null));
      watched = [...new Set(names.filter((n): n is string => n !== null))].sort();
      if (!current && !reconnectTimer && !restartTimer && watched.length) void run();
      else scheduleRestart();
    },
    onQuote: (l) => void listeners.push(l),
    async history(inst: Instrument, tf: Timeframe, count: number) {
      const name = oandaName(inst, overrides);
      if (!name || !token) return [];
      const want = Math.max(1, count);
      const page = (n: number, to?: number) => {
        const q = new URLSearchParams({ price: "B", granularity: GRANULARITY[tf], count: String(Math.min(MAX_CANDLES, n)) });
        if (to !== undefined) q.set("to", String(to / 1000));
        return restSlot(async () => {
          const res = await open(`${apiUrl}/v3/instruments/${encodeURIComponent(name)}/candles?${q}`, new AbortController());
          if (!res.ok) throw await replyError(res);
          return parseOandaCandles(await res.json());
        });
      };
      let bars = await page(want);
      while (bars.length && bars.length < want) {
        const first = bars[0].time;
        const older = (await page(want - bars.length + 1, first)).filter((b) => b.time < first);
        if (!older.length) break;
        bars = [...older, ...bars];
      }
      return bars.slice(-want);
    },
    status: (): FeedStatus => ({ id: "oanda", connected, lastTickAt, error }),
    stop() {
      stopped = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (current) {
        current.stopReason = "stop";
        current.ctrl.abort();
      }
    },
  };
}
