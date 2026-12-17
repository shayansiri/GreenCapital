import { ALL_INSTRUMENTS, type Instrument } from "@/lib/trading/instruments";
import { TF_MS, type Bar, type Timeframe } from "@/lib/trading/candles";
import type { Quote } from "@/lib/trading/math";
import { tradingConfig as cfg } from "../config";
import { fetchWithTimeout, UpstreamError, type Feed, type FeedStatus } from "./types";
import { openMarketSocket, unreachableHint } from "../net";

const INTERVAL: Record<Timeframe, string> = { "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "4h": "4h", "1D": "1d" };
const COALESCE_MS = 100;
const MAX_KLINES = 1000;

export function parseKlines(rows: unknown): Bar[] {
  if (!Array.isArray(rows)) throw new UpstreamError("Binance: invalid klines reply");
  return (rows as unknown[][]).map((r) => ({
    time: Number(r[0]),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
  }));
}

export function parseBookTicker(msg: unknown, now: number): { binance: string; bid: number; ask: number; time: number } | null {
  const m = msg as Record<string, unknown> | null;
  if (!m || typeof m.s !== "string" || typeof m.b !== "string" || typeof m.a !== "string") return null;
  const bid = Number(m.b);
  const ask = Number(m.a);
  if (!(bid > 0 && ask > 0)) return null;
  return { binance: m.s, bid, ask: Math.max(ask, bid), time: now };
}

export function createBinanceFeed(): Feed {
  const listeners: ((q: Quote) => void)[] = [];
  const byBinance = new Map(ALL_INSTRUMENTS.filter((i) => i.binance).map((i) => [i.binance!, i]));
  let wanted = new Set<string>();
  let subscribed = new Set<string>();
  let ws: WebSocket | null = null;
  let open = false;
  let backoff = 1000;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let lastTickAt: number | null = null;
  let error: string | null = null;
  let msgId = 1;
  let warnedUnreachable = false;
  const pending = new Map<string, Quote>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const stream = (binance: string) => `${binance.toLowerCase()}@bookTicker`;

  function flush() {
    flushTimer = null;
    const batch = [...pending.values()];
    pending.clear();
    for (const q of batch) for (const l of listeners) l(q);
  }

  function sync() {
    if (!ws || !open) return;
    const add = [...wanted].filter((s) => !subscribed.has(s));
    const remove = [...subscribed].filter((s) => !wanted.has(s));
    if (add.length) ws.send(JSON.stringify({ method: "SUBSCRIBE", params: add.map(stream), id: msgId++ }));
    if (remove.length) ws.send(JSON.stringify({ method: "UNSUBSCRIBE", params: remove.map(stream), id: msgId++ }));
    subscribed = new Set(wanted);
  }

  function connect() {
    if (stopped || ws || wanted.size === 0) return;
    let socket: WebSocket;
    try {
      socket = openMarketSocket(cfg.binanceWsUrl);
    } catch (e) {
      error = (e as Error).message;
      scheduleReconnect();
      return;
    }
    ws = socket;
    socket.onopen = () => {
      open = true;
      backoff = 1000;
      error = null;
      subscribed = new Set();
      sync();
    };
    socket.onmessage = (ev) => {
      let data: unknown;
      try {
        data = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      const t = parseBookTicker(data, Date.now());
      if (!t) return;
      const inst = byBinance.get(t.binance);
      if (!inst) return;
      lastTickAt = t.time;
      pending.set(inst.id, { symbol: inst.id, bid: t.bid, ask: t.ask, time: t.time });
      if (!flushTimer) flushTimer = setTimeout(flush, COALESCE_MS);
    };
    const gone = () => {
      if (ws !== socket) return;
      if (!open && !warnedUnreachable) {
        warnedUnreachable = true;
        console.warn(`[market] Binance: cannot connect to ${new URL(cfg.binanceWsUrl).host}${unreachableHint()}`);
      }
      ws = null;
      open = false;
      subscribed = new Set();
      scheduleReconnect();
    };
    socket.onclose = gone;
    socket.onerror = () => {
      error = "Binance WebSocket error";
      if (socket.readyState !== 1) gone();
    };
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer || wanted.size === 0) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, backoff);
    backoff = Math.min(backoff * 2, 30_000);
  }

  return {
    id: "binance",
    live: true,
    supports: (inst) => Boolean(inst.binance),
    setSymbols(list) {
      wanted = new Set(list.map((s) => ALL_INSTRUMENTS.find((i) => i.id === s)?.binance).filter((b): b is string => Boolean(b)));
      if (ws) sync();
      else if (!reconnectTimer) connect();
    },
    onQuote: (l) => void listeners.push(l),
    async history(inst: Instrument, tf: Timeframe, count: number) {
      const want = Math.max(1, count);
      const page = async (limit: number, endTime?: number) => {
        const q = new URLSearchParams({ symbol: inst.binance!, interval: INTERVAL[tf], limit: String(Math.min(MAX_KLINES, limit)) });
        if (endTime !== undefined) q.set("endTime", String(endTime));
        const res = await fetchWithTimeout(`${cfg.binanceUrl}/api/v3/klines?${q}`, cfg.upstreamTimeoutMs);
        const body = await res.text();
        if (!res.ok) {
          const restricted = res.status === 451 || res.status === 403;
          throw new UpstreamError(restricted ? "Binance access from this server is restricted" : `Binance: HTTP ${res.status}`, res.status);
        }
        return parseKlines(JSON.parse(body));
      };
      const latest = await page(want);
      if (latest.length >= want || latest.length < Math.min(MAX_KLINES, want)) return latest;
      const step = TF_MS[tf] * MAX_KLINES;
      const pages = Math.ceil((want - latest.length) / MAX_KLINES);
      const older = await Promise.all(Array.from({ length: pages }, (_, k) => page(MAX_KLINES, latest[0].time - k * step - 1)));
      const byTime = new Map<number, Bar>();
      for (const b of [...older.flat(), ...latest]) byTime.set(b.time, b);
      return [...byTime.values()].sort((a, b) => a.time - b.time).slice(-want);
    },
    status: (): FeedStatus => ({ id: "binance", connected: open, lastTickAt, error }),
    stop() {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    },
  };
}
