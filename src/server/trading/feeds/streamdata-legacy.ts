import { INSTRUMENT_MAP, type Instrument } from "@/lib/trading/instruments";
import { marketOpen } from "@/lib/trading/hours";
import type { Quote } from "@/lib/trading/math";
import { tradingConfig as cfg } from "../config";
import { parseCodeOverrides, type Feed, type FeedStatus } from "./types";
import { openMarketSocket } from "../net";
import { diagnoseWebSocket } from "../ws-diagnose";
import { createStreamdataHistory, streamdataError } from "./streamdata-history";

export { streamdataError };


const DEFAULT_CODES: Record<string, string> = { XAUUSD: "FX_XAUUSD" };

export const STREAMDATA_MAX_CONNECTIONS = 5;
const STALL_MS = 90_000;
const LINGER_MS = 60_000;
const RETRY_MS = 3_000;
const MAX_RETRY_MS = 60_000;
const TOKEN_RETRY_MS = 5 * 60_000;

export type StreamdataEvent =
  | { kind: "price"; price: number; time: number; bid?: number; ask?: number }
  | { kind: "error"; code: string }
  | null;

const PRICE_KEYS = ["c", "close", "price", "p", "last", "lp", "value"];
const TIME_KEYS = ["t", "time", "ts", "timestamp", "T"];
const NESTED_KEYS = ["data", "result", "payload", "tick", "quote", "candle", "k", "d"];

const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
const msOf = (t: number) => (Number.isFinite(t) && t > 0 ? (t < 1e12 ? t * 1000 : t) : 0);

function findPrice(v: unknown, depth = 0): Exclude<StreamdataEvent, null | { kind: "error" }> | null {
  if (depth > 4 || !v || typeof v !== "object") return null;
  if (Array.isArray(v)) {
    for (let i = v.length - 1; i >= 0; i--) {
      const hit = findPrice(v[i], depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const m = v as Record<string, unknown>;
  const time = msOf(num(TIME_KEYS.map((k) => m[k]).find((x) => x !== undefined)));
  const bid = num(m.bid ?? m.b);
  const ask = num(m.ask ?? m.a);
  if (bid > 0 && ask > 0) return { kind: "price", price: bid, bid, ask: Math.max(ask, bid), time };
  for (const k of PRICE_KEYS) {
    const price = num(m[k]);
    if (price > 0) return { kind: "price", price, time };
  }
  for (const k of NESTED_KEYS) {
    const hit = findPrice(m[k], depth + 1);
    if (hit) return hit;
  }
  return null;
}

export function parseStreamdataFrame(raw: string): StreamdataEvent {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  const o = m as Record<string, unknown>;
  if (o.s === "error" || o.status === "error") return { kind: "error", code: String(o.errmsg ?? o.error ?? o.message ?? "server_error") };
  const hit = findPrice(m);
  if (hit) return hit;
  if (typeof o.errmsg === "string" || typeof o.error === "string") return { kind: "error", code: String(o.errmsg ?? o.error) };
  return null;
}

export async function frameText(data: unknown): Promise<string> {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  if (ArrayBuffer.isView(data)) return new TextDecoder().decode(data);
  if (typeof Blob !== "undefined" && data instanceof Blob) return data.text();
  return String(data);
}

export type StreamdataFeedOptions = {
  wsUrl?: string;
  token?: string;
  codes?: Record<string, string>;
  spreadPips?: number;
  viaProxy?: boolean;
  now?: () => number;
  WebSocketImpl?: new (url: string) => WebSocket;
  diagnose?: ((url: string) => Promise<string>) | null;
  apiUrl?: string;
  historyDir?: string;
  warmHistory?: boolean;
  fetchImpl?: (url: string) => Promise<Response>;
  historyGapMs?: number;
};

type Conn = {
  symbol: string;
  code: string;
  ws: WebSocket | null;
  open: boolean;
  backoff: number;
  retry: ReturnType<typeof setTimeout> | null;
  linger: ReturnType<typeof setTimeout> | null;
  lastMessageAt: number;
  lastPriceAt: number;
  frames: number;
  lastRaw: string;
  warnedNoPrice: boolean;
  lastPrice: number | null;
  lastSourceTime: number | null;
  error: string | null;
  loggedFirst: boolean;
};

export function createStreamdataFeed(opts: StreamdataFeedOptions = {}): Feed {
  const wsUrl = opts.wsUrl ?? cfg.streamdataWsUrl;
  const token = opts.token ?? cfg.streamdataToken;
  const codes = { ...DEFAULT_CODES, ...(opts.codes ?? parseCodeOverrides(cfg.streamdataSymbols)) };
  const spreadPips = opts.spreadPips ?? cfg.streamdataSpreadPips;
  const now = opts.now ?? Date.now;
  const Impl = opts.WebSocketImpl;
  const viaProxy = opts.viaProxy ?? cfg.streamdataViaProxy;
  const openSocket = Impl
    ? (u: string) => new Impl(u)
    : viaProxy
      ? openMarketSocket
      : (u: string) => new WebSocket(u);
  const diagnose = opts.diagnose !== undefined ? opts.diagnose : Impl || viaProxy ? null : diagnoseWebSocket;
  const wsHost = (() => {
    try {
      return new URL(wsUrl).host;
    } catch {
      return wsUrl;
    }
  })();

  const history = createStreamdataHistory({
    apiUrl: opts.apiUrl ?? cfg.streamdataApiUrl,
    token,
    dir: opts.historyDir ?? cfg.marketDir,
    viaProxy,
    now,
    fetchImpl: opts.fetchImpl,
    gapMs: opts.historyGapMs,
  });
  let warmTimer: ReturnType<typeof setTimeout> | null = null;
  if (token && (opts.warmHistory ?? !Impl)) {
    warmTimer = setTimeout(() => void history.warm(codes), 2_000);
    warmTimer.unref?.();
  }

  const listeners: ((q: Quote) => void)[] = [];
  const conns = new Map<string, Conn>();
  let stopped = false;
  let lastTickAt: number | null = null;
  let warnedCap = false;

  const spreadOf = (inst: Instrument) => (spreadPips != null ? spreadPips * inst.pip : inst.sim.spread);
  const send = (c: Conn, method: "subscribe" | "unsubscribe") => {
    if (c.ws && c.open) c.ws.send(JSON.stringify({ method, token, symbol: c.code }));
  };

  const sample = (raw: string) => (token ? raw.split(token).join("***") : raw).replace(/\s+/g, " ").slice(0, 300);
  let framesLogged = 0;

  function onFrame(c: Conn, raw: string) {
    c.lastMessageAt = now();
    c.frames++;
    c.lastRaw = raw;
    if (framesLogged < 3) {
      framesLogged++;
      console.log(`[market] StreamData ${c.code} frame: ${sample(raw)}`);
    }
    const ev = parseStreamdataFrame(raw);
    if (!ev) return;
    if (ev.kind === "error") {
      const { message, retryMs } = streamdataError(ev.code);
      if (c.error !== message) console.warn(`[market] ${message}`);
      c.error = message;
      c.backoff = retryMs;
      c.ws?.close();
      return;
    }
    const inst = INSTRUMENT_MAP[c.symbol];
    if (!inst) return;
    if (c.error?.startsWith("StreamData: cannot connect")) console.log(`[market] StreamData: connected to ${wsHost} again; ${c.code} prices are flowing`);
    c.error = null;
    c.backoff = RETRY_MS;
    c.lastPriceAt = now();
    c.warnedNoPrice = false;
    if (!c.loggedFirst) {
      c.loggedFirst = true;
      const age = ev.time ? Math.round((now() - ev.time) / 1000) : null;
      console.log(`[market] StreamData: first ${c.code} price ${ev.price}${age !== null ? ` (its candle started ${age}s ago)` : ""}`);
    }
    if (c.lastPrice === ev.price && c.lastSourceTime === ev.time) return;
    c.lastPrice = ev.price;
    c.lastSourceTime = ev.time;
    const bid = Number((ev.bid ?? ev.price).toFixed(inst.digits));
    const ask = Number((ev.ask ?? bid + spreadOf(inst)).toFixed(inst.digits));
    const q: Quote = { symbol: c.symbol, bid, ask, time: now() };
    lastTickAt = q.time;
    for (const l of listeners) l(q);
  }

  function connect(c: Conn) {
    if (stopped || c.ws || !token || conns.get(c.symbol) !== c) return;
    let socket: WebSocket;
    try {
      socket = openSocket(wsUrl);
    } catch (e) {
      c.error = (e as Error).message;
      scheduleReconnect(c);
      return;
    }
    c.ws = socket;
    try {
      socket.binaryType = "arraybuffer";
    } catch {
    }
    socket.onopen = () => {
      c.open = true;
      c.lastMessageAt = now();
      c.lastPriceAt = now();
      send(c, "subscribe");
    };
    socket.onmessage = (ev) => {
      const data: unknown = ev.data;
      if (typeof data === "string") onFrame(c, data);
      else void frameText(data).then((text) => c.ws === socket && onFrame(c, text), () => undefined);
    };
    const gone = () => {
      if (c.ws !== socket) return;
      if (c.linger) return close(c);
      if (!c.open && !c.error) {
        const failed = `StreamData: cannot connect to ${wsHost}${viaProxy ? " (through MARKET_PROXY)" : ""}`;
        c.error = failed;
        if (diagnose) {
          diagnose(wsUrl).then(
            (why) => {
              if (c.error !== failed) return;
              c.error = `${failed}: ${why}`;
              console.warn(`[market] ${c.error}`);
            },
            () => console.warn(`[market] ${failed}`),
          );
        } else console.warn(`[market] ${failed}`);
      }
      c.ws = null;
      c.open = false;
      scheduleReconnect(c);
    };
    socket.onclose = gone;
    socket.onerror = () => {
      if (socket.readyState !== 1) gone();
    };
  }

  function scheduleReconnect(c: Conn) {
    if (stopped || c.retry || conns.get(c.symbol) !== c) return;
    c.retry = setTimeout(() => {
      c.retry = null;
      connect(c);
    }, c.backoff);
    c.backoff = Math.min(Math.max(c.backoff * 2, RETRY_MS), Math.max(c.backoff, MAX_RETRY_MS));
  }

  function close(c: Conn) {
    conns.delete(c.symbol);
    if (c.retry) clearTimeout(c.retry);
    if (c.linger) clearTimeout(c.linger);
    send(c, "unsubscribe");
    const ws = c.ws;
    c.ws = null;
    c.open = false;
    ws?.close();
  }

  const watchdog = setInterval(() => {
    const t = now();
    for (const c of conns.values()) {
      const inst = INSTRUMENT_MAP[c.symbol];
      if (!c.open || c.linger || !inst || !marketOpen(inst, t)) continue;
      if (t - c.lastMessageAt > STALL_MS) {
        c.error = "StreamData: nothing received for 90 s after subscribing; reconnecting";
        console.warn(`[market] ${c.error} (${c.code}; ${c.frames} frames on this connection)`);
        c.ws?.close();
      } else if (t - c.lastPriceAt > STALL_MS && !c.warnedNoPrice) {
        c.warnedNoPrice = true;
        c.error = "StreamData: frames arrive but none has a price in a known format";
        console.warn(`[market] ${c.error} (${c.code}; ${c.frames} frames; last: ${sample(c.lastRaw)})`);
      }
    }
  }, 15_000);
  watchdog.unref?.();

  return {
    id: "streamdata",
    live: true,
    supports: (inst) => Boolean(codes[inst.id]),
    async history(inst, tf, count) {
      const code = codes[inst.id];
      if (!code || !token) return [];
      return history.bars(inst, code, tf, count);
    },
    setSymbols(list) {
      const wanted = [...new Set(list.filter((s) => codes[s]))];
      if (wanted.length > STREAMDATA_MAX_CONNECTIONS && !warnedCap) {
        warnedCap = true;
        console.warn(`[market] StreamData allows ${STREAMDATA_MAX_CONNECTIONS} connections per token; the rest use the other price sources`);
      }
      const keep = new Set(wanted.slice(0, STREAMDATA_MAX_CONNECTIONS));
      for (const symbol of keep) {
        const c = conns.get(symbol);
        if (c) {
          if (c.linger) clearTimeout(c.linger);
          c.linger = null;
          continue;
        }
        const fresh: Conn = {
          symbol,
          code: codes[symbol],
          ws: null,
          open: false,
          backoff: RETRY_MS,
          retry: null,
          linger: null,
          lastMessageAt: 0,
          lastPriceAt: 0,
          frames: 0,
          lastRaw: "",
          warnedNoPrice: false,
          lastPrice: null,
          lastSourceTime: null,
          error: null,
          loggedFirst: false,
        };
        conns.set(symbol, fresh);
        connect(fresh);
      }
      for (const c of conns.values()) {
        if (keep.has(c.symbol) || c.linger) continue;
        c.linger = setTimeout(() => close(c), LINGER_MS);
        c.linger.unref?.();
      }
    },
    onQuote: (l) => void listeners.push(l),
    status: (): FeedStatus => {
      const list = [...conns.values()];
      return {
        id: "streamdata",
        connected: list.some((c) => c.open),
        lastTickAt,
        error: token ? (list.find((c) => c.error)?.error ?? null) : "StreamData: STREAMDATA_TOKEN is not set",
      };
    },
    stop() {
      stopped = true;
      if (warmTimer) clearTimeout(warmTimer);
      clearInterval(watchdog);
      for (const c of [...conns.values()]) close(c);
    },
  };
}
