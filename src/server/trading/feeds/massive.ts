import { ALL_INSTRUMENTS, type Instrument } from "@/lib/trading/instruments";
import { marketOpen } from "@/lib/trading/hours";
import type { Quote } from "@/lib/trading/math";
import { tradingConfig as cfg } from "../config";
import type { Feed, FeedStatus } from "./types";
import { openMarketSocket, unreachableHint } from "../net";

export type MassiveChannel = "C" | "CAS";

export function massivePair(inst: Instrument): string | null {
  if (inst.group === "metal" ? inst.id !== "XAUUSD" && inst.id !== "XAGUSD" : inst.group !== "forex" || !/^[A-Z]{6}$/.test(inst.id)) return null;
  return `${inst.id.slice(0, 3)}/${inst.id.slice(3)}`;
}

export type TickerStyle = "dash" | "slash";
const tickerOf = (pair: string, style: TickerStyle) => (style === "dash" ? pair.replace("/", "-") : pair);
const normPair = (p: string) => p.toUpperCase().replace("-", "/");

export type MassiveEvent =
  | { kind: "quote"; pair: string; bid: number; ask: number; time: number }
  | { kind: "bar"; pair: string; close: number; time: number }
  | { kind: "status"; status: string; message: string };

export function parseMassiveFrame(raw: string): MassiveEvent[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  const out: MassiveEvent[] = [];
  for (const m of Array.isArray(data) ? data : [data]) {
    if (!m || typeof m !== "object") continue;
    const e = m as Record<string, unknown>;
    if (e.ev === "status") {
      out.push({ kind: "status", status: String(e.status ?? ""), message: String(e.message ?? "") });
    } else if (e.ev === "C" && typeof e.p === "string") {
      const bid = Number(e.b);
      const ask = Number(e.a);
      const time = Number(e.t);
      if (bid > 0 && ask > 0 && Number.isFinite(time)) out.push({ kind: "quote", pair: normPair(e.p), bid, ask: Math.max(ask, bid), time });
    } else if ((e.ev === "CAS" || e.ev === "CA") && typeof e.pair === "string") {
      const close = Number(e.c);
      const start = Number(e.s);
      const end = e.e === undefined ? start + (e.ev === "CA" ? 60_000 : 1000) : Number(e.e);
      if (close > 0 && Number.isFinite(end)) out.push({ kind: "bar", pair: normPair(e.pair), close, time: end });
    }
  }
  return out;
}

export type MassiveFeedOptions = {
  url?: string;
  apiKey?: string;
  channel?: MassiveChannel;
  WebSocketImpl?: new (url: string) => WebSocket;
  now?: () => number;
  detectAfterMs?: number;
};

const AUTH_RETRY_MS = 5 * 60_000;

export function createMassiveFeed(opts: MassiveFeedOptions = {}): Feed {
  const url = opts.url ?? cfg.massiveWsUrl;
  const apiKey = opts.apiKey ?? cfg.massiveApiKey;
  const channel = opts.channel ?? cfg.massiveChannel;
  const Impl = opts.WebSocketImpl;
  const openSocket = Impl ? (u: string) => new Impl(u) : openMarketSocket;
  const now = opts.now ?? Date.now;
  const detectAfter = opts.detectAfterMs ?? 30_000;

  const byPair = new Map<string, Instrument>();
  for (const inst of ALL_INSTRUMENTS) {
    const pair = massivePair(inst);
    if (pair) byPair.set(pair, inst);
  }
  const listeners: ((q: Quote) => void)[] = [];
  let wanted = new Set<string>();
  let subscribed = new Set<string>();
  let ws: WebSocket | null = null;
  let authed = false;
  let stopped = false;
  let backoff = 1000;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let lastTickAt: number | null = null;
  let error: string | null = null;
  let style: TickerStyle = "dash";
  let styleConfirmed = false;
  let waitingSince = 0;
  let switches = 0;
  let everOpened = false;
  let warnedUnreachable = false;

  function send(action: "subscribe" | "unsubscribe", pairs: string[]) {
    if (!ws || !authed || pairs.length === 0) return;
    ws.send(JSON.stringify({ action, params: pairs.map((p) => `${channel}.${tickerOf(p, style)}`).join(",") }));
  }

  function sync() {
    if (!ws || !authed) return;
    const add = [...wanted].filter((p) => !subscribed.has(p));
    const remove = [...subscribed].filter((p) => !wanted.has(p));
    if (subscribed.size === 0 && add.length) waitingSince = now();
    send("unsubscribe", remove);
    send("subscribe", add);
    subscribed = new Set(wanted);
  }

  function checkSpelling() {
    if (!authed || styleConfirmed || subscribed.size === 0) return;
    const t = now();
    if (![...subscribed].some((p) => marketOpen(byPair.get(p)!, t))) {
      waitingSince = t;
      return;
    }
    if (t - waitingSince < detectAfter) return;
    const pairs = [...subscribed];
    send("unsubscribe", pairs);
    style = style === "dash" ? "slash" : "dash";
    send("subscribe", pairs);
    waitingSince = t;
    if (switches++ < 2) console.warn(`[market] Massive sent no ${channel} data yet; subscribing as ${tickerOf("EUR/USD", style)} instead`);
  }
  const spellingTimer = setInterval(checkSpelling, Math.max(1000, Math.min(10_000, detectAfter / 3)));
  spellingTimer.unref?.();

  function emit(inst: Instrument, bid: number, ask: number, time: number) {
    const q: Quote = { symbol: inst.id, bid, ask, time: Math.min(time, now()) };
    lastTickAt = q.time;
    styleConfirmed = true;
    for (const l of listeners) l(q);
  }

  function onFrame(raw: string) {
    for (const ev of parseMassiveFrame(raw)) {
      if (ev.kind === "status") {
        if (ev.status === "auth_success") {
          authed = true;
          error = null;
          backoff = 1000;
          subscribed = new Set();
          sync();
        } else if (ev.status === "auth_failed") {
          error = `Massive: ${ev.message || "authentication failed"}`;
          console.error(`[market] ${error}; check MASSIVE_API_KEY`);
          backoff = AUTH_RETRY_MS;
          ws?.close();
        } else if (ev.status !== "connected" && ev.status !== "success") {
          error = `Massive: ${ev.message || ev.status}`;
          console.warn(`[market] ${error}`);
        }
        continue;
      }
      const inst = byPair.get(ev.pair);
      if (!inst || !wanted.has(ev.pair)) continue;
      if (ev.kind === "quote") emit(inst, ev.bid, ev.ask, ev.time);
      else {
        const half = inst.sim.spread / 2;
        const round = (n: number) => Number(n.toFixed(inst.digits));
        emit(inst, round(ev.close - half), round(ev.close + half), ev.time);
      }
    }
  }

  function connect() {
    if (stopped || ws || wanted.size === 0 || !apiKey) return;
    let socket: WebSocket;
    try {
      socket = openSocket(url);
    } catch (e) {
      error = (e as Error).message;
      scheduleReconnect();
      return;
    }
    ws = socket;
    socket.onopen = () => {
      everOpened = true;
      socket.send(JSON.stringify({ action: "auth", params: apiKey }));
    };
    socket.onmessage = (ev) => onFrame(String(ev.data));
    const gone = () => {
      if (ws !== socket) return;
      if (!everOpened && !warnedUnreachable) {
        warnedUnreachable = true;
        console.warn(`[market] Massive: cannot connect to ${new URL(url).host}${unreachableHint()}`);
      }
      ws = null;
      authed = false;
      subscribed = new Set();
      scheduleReconnect();
    };
    socket.onclose = gone;
    socket.onerror = () => {
      error ??= "Massive WebSocket error";
      if (socket.readyState !== 1) gone();
    };
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer || wanted.size === 0) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, backoff);
    backoff = Math.min(Math.max(backoff * 2, 1000), AUTH_RETRY_MS);
  }

  return {
    id: "massive",
    live: true,
    yieldToPrimary: true,
    supports: (inst) => massivePair(inst) !== null,
    setSymbols(list) {
      wanted = new Set(
        list
          .map((s) => ALL_INSTRUMENTS.find((i) => i.id === s))
          .map((i) => (i ? massivePair(i) : null))
          .filter((p): p is string => p !== null),
      );
      if (ws) sync();
      else if (!reconnectTimer) connect();
    },
    onQuote: (l) => void listeners.push(l),
    status: (): FeedStatus => ({ id: "massive", connected: authed, lastTickAt, error }),
    stop() {
      stopped = true;
      clearInterval(spellingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    },
  };
}
