import { ALL_INSTRUMENTS, type Instrument } from "@/lib/trading/instruments";
import type { Bar, Timeframe } from "@/lib/trading/candles";
import type { Quote } from "@/lib/trading/math";
import { tradingConfig as cfg } from "../config";
import { fetchWithTimeout, parseCodeOverrides, UpstreamError, type Feed, type FeedStatus } from "./types";
import { openMarketSocket, unreachableHint } from "../net";

const NAMED: Record<string, string> = { XAUUSD: "GOLD", XAGUSD: "Silver", USOIL: "USOIL", UKOIL: "UKOIL" };

export { parseCodeOverrides };

export function alltickCode(inst: Instrument, overrides: Record<string, string> = {}): string | null {
  if (overrides[inst.id]) return overrides[inst.id];
  if (NAMED[inst.id]) return NAMED[inst.id];
  if (inst.group === "forex") return inst.id;
  if (inst.group === "crypto" && inst.binance) return inst.binance;
  return null;
}

const KLINE_TYPE: Record<Timeframe, number> = { "1m": 1, "5m": 2, "15m": 3, "30m": 4, "1h": 5, "4h": 7, "1D": 8 };

const CMD = {
  heartbeat: 22000,
  subscribeDepth: 22002,
  pushDepth: 22999,
} as const;

const ms = (t: number) => (t < 1e12 ? t * 1000 : t);

export type AlltickEvent =
  | { kind: "depth"; code: string; bid: number; ask: number; time: number }
  | { kind: "reply"; cmd: number; ret: number; msg: string };

export function parseAlltickFrame(raw: string): AlltickEvent | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  const cmd = Number(m.cmd_id);
  if (cmd === CMD.pushDepth) {
    const d = (m.data ?? {}) as { code?: unknown; tick_time?: unknown; bids?: { price?: unknown }[]; asks?: { price?: unknown }[] };
    const bid = Number(d.bids?.[0]?.price);
    const ask = Number(d.asks?.[0]?.price);
    const time = ms(Number(d.tick_time));
    if (typeof d.code !== "string" || !(bid > 0) || !(ask > 0) || !Number.isFinite(time)) return null;
    return { kind: "depth", code: d.code, bid, ask: Math.max(ask, bid), time };
  }
  if (m.ret !== undefined) return { kind: "reply", cmd, ret: Number(m.ret), msg: String(m.msg ?? "") };
  return null;
}

export function parseAlltickKlines(body: unknown): Bar[] {
  const list = (body as { data?: { kline_list?: Record<string, string>[] } } | null)?.data?.kline_list;
  if (!Array.isArray(list)) throw new UpstreamError("AllTick: invalid kline reply");
  return list
    .map((k) => ({
      time: ms(Number(k.timestamp)),
      open: Number(k.open_price),
      high: Number(k.high_price),
      low: Number(k.low_price),
      close: Number(k.close_price),
    }))
    .filter((b) => Number.isFinite(b.time) && b.open > 0 && b.close > 0)
    .sort((a, b) => a.time - b.time);
}

function replyError(ret: number, msg: string): string {
  switch (ret) {
    case 401:
      return "AllTick: token invalid or expired (check ALLTICK_TOKEN)";
    case 603:
      return "AllTick: more symbols than the plan allows (check ALLTICK_MAX_SYMBOLS)";
    case 600:
    case 604:
      return `AllTick: ${msg || "a product code is invalid or not in the plan"}`;
    case 429:
    case 605:
    case 606:
      return "AllTick: too many requests";
    default:
      return `AllTick: ${msg || `error ${ret}`}`;
  }
}

export type AlltickFeedOptions = {
  wsUrl?: string;
  apiUrl?: string;
  token?: string;
  maxSymbols?: number;
  httpIntervalMs?: number;
  codes?: Record<string, string>;
  WebSocketImpl?: new (url: string) => WebSocket;
};

const SEND_GAP_MS = 1100;
const HEARTBEAT_MS = 10_000;
const TOKEN_RETRY_MS = 5 * 60_000;

export function createAlltickFeed(opts: AlltickFeedOptions = {}): Feed {
  const wsUrl = opts.wsUrl ?? cfg.alltickWsUrl;
  const apiUrl = (opts.apiUrl ?? cfg.alltickApiUrl).replace(/\/$/, "");
  const token = opts.token ?? cfg.alltickToken;
  const maxSymbols = opts.maxSymbols ?? cfg.alltickMaxSymbols;
  const httpInterval = opts.httpIntervalMs ?? cfg.alltickHttpIntervalMs;
  const overrides = opts.codes ?? parseCodeOverrides(cfg.alltickCodes);
  const Impl = opts.WebSocketImpl;
  const openSocket = Impl ? (u: string) => new Impl(u) : openMarketSocket;

  const byCode = new Map<string, Instrument>();
  for (const inst of ALL_INSTRUMENTS) {
    const code = alltickCode(inst, overrides);
    if (code) byCode.set(code, inst);
  }
  const listeners: ((q: Quote) => void)[] = [];
  let wanted: string[] = [];
  let sentKey: string | null = null;
  let ws: WebSocket | null = null;
  let open = false;
  let stopped = false;
  let backoff = 3000;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let lastTickAt: number | null = null;
  let error: string | null = null;
  let warnedCap = false;
  let everOpened = false;
  let warnedUnreachable = false;
  let seq = 1;

  let outbox: { cmd_id: number }[] = [];
  let lastSendAt = 0;
  let sendTimer: ReturnType<typeof setTimeout> | null = null;

  const request = (cmd_id: number, data: object) => ({ cmd_id, seq_id: seq++, trace: `sabzineh-${Date.now()}-${seq}`, data });

  function pump() {
    if (!ws || !open || sendTimer || outbox.length === 0) return;
    const wait = lastSendAt + SEND_GAP_MS - Date.now();
    if (wait > 0) {
      sendTimer = setTimeout(() => {
        sendTimer = null;
        pump();
      }, wait);
      return;
    }
    ws.send(JSON.stringify(outbox.shift()));
    lastSendAt = Date.now();
    pump();
  }

  function subscribe() {
    const key = wanted.join(",");
    if (!open || wanted.length === 0 || key === sentKey) return;
    sentKey = key;
    outbox = outbox.filter((m) => m.cmd_id !== CMD.subscribeDepth);
    outbox.push(request(CMD.subscribeDepth, { symbol_list: wanted.map((code) => ({ code, depth_level: 1 })) }));
    pump();
  }

  const heartbeat = setInterval(() => {
    if (!open || outbox.some((m) => m.cmd_id === CMD.heartbeat)) return;
    outbox.push(request(CMD.heartbeat, {}));
    pump();
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  function onFrame(raw: string) {
    const ev = parseAlltickFrame(raw);
    if (!ev) return;
    if (ev.kind === "depth") {
      const inst = byCode.get(ev.code);
      if (!inst || !wanted.includes(ev.code)) return;
      const q: Quote = { symbol: inst.id, bid: ev.bid, ask: ev.ask, time: Math.min(ev.time, Date.now()) };
      lastTickAt = q.time;
      error = null;
      backoff = 3000;
      for (const l of listeners) l(q);
      return;
    }
    if (ev.ret === 200) {
      backoff = 3000;
      return;
    }
    error = replyError(ev.ret, ev.msg);
    console.warn(`[market] ${error}`);
    if (ev.ret === 401) {
      backoff = TOKEN_RETRY_MS;
      ws?.close();
    } else if (ev.ret === 606) backoff = Math.max(backoff, 10_000);
  }

  function connect() {
    if (stopped || ws || wanted.length === 0 || !token) return;
    const url = new URL(wsUrl);
    url.searchParams.set("token", token);
    let socket: WebSocket;
    try {
      socket = openSocket(url.toString());
    } catch (e) {
      error = (e as Error).message;
      scheduleReconnect();
      return;
    }
    ws = socket;
    socket.onopen = () => {
      open = true;
      everOpened = true;
      sentKey = null;
      outbox = [];
      lastSendAt = 0;
      subscribe();
    };
    socket.onmessage = (ev) => onFrame(String(ev.data));
    const gone = () => {
      if (ws !== socket) return;
      if (!everOpened && !warnedUnreachable) {
        warnedUnreachable = true;
        console.warn(`[market] AllTick: cannot connect to ${new URL(wsUrl).host}${unreachableHint()}`);
      }
      ws = null;
      open = false;
      sentKey = null;
      outbox = [];
      if (sendTimer) clearTimeout(sendTimer);
      sendTimer = null;
      scheduleReconnect();
    };
    socket.onclose = gone;
    socket.onerror = () => {
      error ??= "AllTick WebSocket error";
      if (socket.readyState !== 1) gone();
    };
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer || wanted.length === 0) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, backoff);
    backoff = Math.min(Math.max(backoff * 2, 3000), TOKEN_RETRY_MS);
  }

  const waiting: (() => void)[] = [];
  let lastHttpAt = 0;
  let httpTimer: ReturnType<typeof setTimeout> | null = null;
  function drain() {
    if (httpTimer || waiting.length === 0) return;
    const wait = lastHttpAt + httpInterval - Date.now();
    if (wait > 0) {
      httpTimer = setTimeout(() => {
        httpTimer = null;
        drain();
      }, wait);
      return;
    }
    lastHttpAt = Date.now();
    waiting.pop()!();
    drain();
  }
  function throttled<T>(run: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      waiting.push(() => run().then(resolve, reject));
      drain();
    });
  }


  return {
    id: "alltick",
    live: true,
    yieldToPrimary: true,
    historyFallback: true,
    supports: (inst) => alltickCode(inst, overrides) !== null,
    setSymbols(list) {
      const codes = [...new Set(list.map((s) => ALL_INSTRUMENTS.find((i) => i.id === s)).map((i) => (i ? alltickCode(i, overrides) : null)))].filter(
        (c): c is string => c !== null,
      );
      if (codes.length > maxSymbols && !warnedCap) {
        warnedCap = true;
        console.warn(`[market] AllTick streams the first ${maxSymbols} symbols on this plan; the rest use the other price sources`);
      }
      wanted = codes.slice(0, maxSymbols);
      if (ws) subscribe();
      else if (!reconnectTimer) connect();
    },
    onQuote: (l) => void listeners.push(l),
    async history(inst: Instrument, tf: Timeframe, count: number) {
      const code = alltickCode(inst, overrides);
      if (!code || !token) return [];
      const query = JSON.stringify({
        trace: `sabzineh-${Date.now()}`,
        data: { code, kline_type: KLINE_TYPE[tf], kline_timestamp_end: 0, query_kline_num: Math.min(500, count), adjust_type: 0 },
      });
      const res = await throttled(() =>
        fetchWithTimeout(`${apiUrl}/kline?token=${encodeURIComponent(token)}&query=${encodeURIComponent(query)}`, cfg.upstreamTimeoutMs),
      );
      if (!res.ok) throw new UpstreamError(`AllTick: HTTP ${res.status}`, res.status);
      const body = (await res.json()) as { ret?: number; msg?: string };
      if (body.ret !== 200) throw new UpstreamError(replyError(Number(body.ret), body.msg ?? ""), Number(body.ret));
      return parseAlltickKlines(body);
    },
    status: (): FeedStatus => ({ id: "alltick", connected: open, lastTickAt, error }),
    stop() {
      stopped = true;
      clearInterval(heartbeat);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (sendTimer) clearTimeout(sendTimer);
      if (httpTimer) clearTimeout(httpTimer);
      ws?.close();
    },
  };
}
