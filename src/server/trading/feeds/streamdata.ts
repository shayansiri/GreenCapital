import { INSTRUMENT_MAP, INSTRUMENTS, type Instrument } from "@/lib/trading/instruments";
import { aggregate, TF_MS, TIMEFRAMES, type Bar, type Timeframe } from "@/lib/trading/candles";
import type { Quote } from "@/lib/trading/math";
import { tradingConfig as cfg } from "../config";
import { openMarketSocket } from "../net";
import { diagnoseWebSocket } from "../ws-diagnose";
import { parseCodeOverrides, type Feed, type FeedStatus } from "./types";
import {
  createStreamdataApi,
  describeStreamdataError,
  readCandle,
  StreamdataError,
  type QuoteRow,
  type SdCandle,
  type SdTimeframe,
  type StreamdataApi,
  type SymbolRow,
} from "./streamdata-api";


export const SD_TF: Record<Timeframe, SdTimeframe> = { "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "4h": "4h", "1D": "1d" };
const TF_OF: Record<string, Timeframe> = Object.fromEntries(Object.entries(SD_TF).map(([k, v]) => [v, k as Timeframe]));

const ALIASES: Record<string, string[]> = {
  XAUUSD: ["GOLD"],
  XAGUSD: ["SILVER"],
  US30: ["DJI", "DJ30", "DJIA", "DOW", "DOW30", "DOWJONES", "WS30", "US30USD", "USA30", "US30CASH"],
  NAS100: ["US100", "NDX", "NAS", "NASDAQ100", "USTEC", "USTECH", "USTECH100", "NAS100USD", "USATECH", "US100CASH"],
  SPX500: ["US500", "SPX", "SP500", "SPX500USD", "USA500", "US500CASH", "SANDP500"],
};
const DESCRIBED: Record<string, RegExp> = { US30: /dow\s*jones/i, NAS100: /nasdaq[\s-]*100/i, SPX500: /s\s*&\s*p\s*500/i };

const alnum = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

function namesOf(symbol: string): string[] {
  const after = symbol.split(":").pop() ?? symbol;
  const bare = after.replace(/^(FX|FOREX|CFD|IDX|INDEX|IND|CASH|OANDA|FXCM|ICMARKETS|PEPPERSTONE)[_.-]/i, "");
  return [...new Set([symbol, after, bare].map(alnum))];
}

export function mapStreamdataSymbols(rows: SymbolRow[], overrides: Record<string, string> = {}): Map<string, SymbolRow> {
  const live = rows.filter((r) => r?.live && typeof r.symbol === "string");
  const ranked = [...live].sort((a, b) => Number(b.live?.ws !== false) - Number(a.live?.ws !== false));
  const byName = new Map<string, SymbolRow>();
  for (const r of ranked) for (const n of namesOf(r.symbol)) if (!byName.has(n)) byName.set(n, r);

  const out = new Map<string, SymbolRow>();
  const taken = new Set<string>();
  const take = (id: string, row: SymbolRow | undefined) => {
    if (!row || taken.has(row.symbol) || out.has(id)) return;
    out.set(id, row);
    taken.add(row.symbol);
  };
  for (const [id, code] of Object.entries(overrides)) {
    if (INSTRUMENT_MAP[id]) take(id, live.find((r) => r.symbol === code) ?? byName.get(alnum(code)));
  }
  for (const inst of INSTRUMENTS) {
    if (out.has(inst.id) || overrides[inst.id]) continue;
    for (const name of [inst.id, ...(ALIASES[inst.id] ?? [])]) {
      const row = byName.get(alnum(name));
      if (row && !taken.has(row.symbol)) {
        take(inst.id, row);
        break;
      }
    }
    const described = DESCRIBED[inst.id];
    if (!out.has(inst.id) && described) take(inst.id, ranked.find((r) => !taken.has(r.symbol) && described.test(r.description ?? "") && !/future|e-?mini/i.test(r.description ?? "")));
  }
  return out;
}

export async function frameText(data: unknown): Promise<string> {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  if (ArrayBuffer.isView(data)) return new TextDecoder().decode(data);
  if (typeof Blob !== "undefined" && data instanceof Blob) return data.text();
  return String(data);
}

export type StreamdataCandle = Bar & { volume?: number;   at: number };

export type StreamdataDetails = {
  configured: boolean;
  endpoint: string | null;
  live: "websocket" | "rest" | "down";
  readySince: number | null;
  error: { log: string; fa: string } | null;
  planSymbols: number;
  missing: string[];
  symbols: {
    symbol: string;
    code: string;
    ws: boolean;
    history: boolean;
    bid: number | null;
    ask: number | null;
    time: number | null;
    liveAt: number | null;
    candles: Partial<Record<Timeframe, StreamdataCandle>>;
    note: string | null;
  }[];
};

export interface StreamdataFeed extends Feed {
  details(): StreamdataDetails;
}

export type StreamdataFeedOptions = {
  apiKey?: string;
  endpoints?: string[];
  overrides?: Record<string, string>;
  spreadPips?: number;
  viaProxy?: boolean;
  now?: () => number;
  WebSocketImpl?: new (url: string) => WebSocket;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  diagnose?: ((url: string) => Promise<string>) | null;
  gapMs?: number;
  startDelayMs?: number;
  api?: StreamdataApi;
};

const RETRY_MS = 3_000;
const MAX_RETRY_MS = 60_000;
const PING_MS = 20_000;
const SILENT_MS = 60_000;
const AUTH_WAIT_MS = 10_000;
const CANDLE_POLL_MS = 60_000;
const REST_LIVE_MS = 6_000;
const WS_FRESH_MS = 15_000;
const SAME_EVERY_MS = 5_000;
const CANDLE_FRESH_MS = 3 * 60_000;
const HISTORY_TTL_MS = 60_000;
const REDISCOVER_MS = 60 * 60_000;

type SymState = {
  lastKey: string;
  lastTime: number;
  lastEmitAt: number;
  bid: number | null;
  ask: number | null;
  liveAt: number;
  candles: Partial<Record<Timeframe, StreamdataCandle>>;
  note: string | null;
};

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const offers = (list: SdTimeframe[] | undefined, tf: SdTimeframe) => !list?.length || list.includes(tf);

export function createStreamdataFeed(opts: StreamdataFeedOptions = {}): StreamdataFeed {
  const apiKey = opts.apiKey ?? cfg.streamdataApiKey;
  const now = opts.now ?? Date.now;
  const viaProxy = opts.viaProxy ?? cfg.streamdataViaProxy;
  const spreadPips = opts.spreadPips ?? cfg.streamdataSpreadPips;
  const overrides = opts.overrides ?? parseCodeOverrides(cfg.streamdataSymbols);
  const api = opts.api ?? createStreamdataApi({ apiKey, endpoints: opts.endpoints ?? cfg.streamdataEndpoints, viaProxy, fetchImpl: opts.fetchImpl, gapMs: opts.gapMs, now });
  const Impl = opts.WebSocketImpl;
  const openSocket = Impl ? (u: string) => new Impl(u) : viaProxy ? openMarketSocket : (u: string) => new WebSocket(u);
  const diagnose = opts.diagnose !== undefined ? opts.diagnose : Impl || viaProxy ? null : diagnoseWebSocket;

  const listeners: ((q: Quote) => void)[] = [];
  const changeListeners: (() => void)[] = [];
  let stopped = false;
  let lastTickAt: number | null = null;
  let error: { log: string; fa: string; from: "api" | "ws" } | null = null;

  function fail(e: unknown, from: "api" | "ws" = "api") {
    const err = e instanceof StreamdataError ? { log: e.message, fa: e.fa } : e && typeof e === "object" && "fa" in e ? (e as { log: string; fa: string }) : { log: `StreamData: ${(e as Error)?.message ?? e}`, fa: `خطای استریم‌دیتا: ${(e as Error)?.message ?? e}` };
    if (error?.log !== err.log) console.warn(`[market] ${err.log}`);
    error = { log: err.log, fa: err.fa, from };
  }
  const retryOf = (e: unknown, floor = RETRY_MS) => Math.min(10 * 60_000, Math.max(floor, e instanceof StreamdataError ? e.retryMs : 15_000));


  let rows = new Map<string, SymbolRow>();
  let symbolOf = new Map<string, string>();
  let planSymbols = 0;
  let missing: string[] = [];
  let discovered = false;
  let discoverTimer: ReturnType<typeof setTimeout> | null = null;
  const states = new Map<string, SymState>();
  const stateOf = (id: string) => {
    let s = states.get(id);
    if (!s) {
      s = { lastKey: "", lastTime: 0, lastEmitAt: 0, bid: null, ask: null, liveAt: 0, candles: {}, note: null };
      states.set(id, s);
    }
    return s;
  };

  function setRows(map: Map<string, SymbolRow>) {
    const before = [...rows.keys()].join(",");
    rows = map;
    symbolOf = new Map([...map].map(([id, r]) => [r.symbol, id]));
    if ([...map.keys()].join(",") !== before) for (const l of changeListeners) l();
  }

  async function discover() {
    discoverTimer = null;
    if (stopped) return;
    try {
      const { symbols } = await api.symbols();
      if (stopped) return;
      const map = mapStreamdataSymbols(symbols, overrides);
      const changed = [...map.keys()].join(",") !== [...rows.keys()].join(",");
      planSymbols = symbols.length;
      missing = INSTRUMENTS.map((i) => i.id).filter((id) => !map.has(id));
      for (const [id, code] of Object.entries(overrides)) if (!map.has(id)) console.warn(`[market] StreamData: STREAMDATA_SYMBOLS names ${code} for ${id}, but the plan has no such symbol with the LIVE service`);
      if (!discovered || changed) {
        const named = [...map].map(([id, r]) => (alnum(r.symbol) === id ? id : `${id}=${r.symbol}`));
        const withHistory = [...map.values()].filter((r) => r.history).length;
        console.log(
          `[market] StreamData: ${map.size} of the plan's ${symbols.length} symbols used: ${named.join(", ") || "none"}` +
            (withHistory ? `; chart history for ${withHistory}` : "; chart history from the other sources (the plan has no HISTORY service for them)") +
            (missing.length ? `; not on the plan: ${missing.join(", ")}` : ""),
        );
      }
      discovered = true;
      if (error?.from === "api") error = null;
      setRows(map);
      connect();
      syncSubscriptions();
      startPolling();
      discoverTimer = setTimeout(() => void discover(), REDISCOVER_MS);
    } catch (e) {
      fail(e);
      discoverTimer = setTimeout(() => void discover(), retryOf(e, 15_000));
    }
    discoverTimer?.unref?.();
  }

  function drop(code: string, why: string) {
    const id = symbolOf.get(code);
    if (!id) return;
    const d = describeStreamdataError(why, code);
    stateOf(id).note = d.fa;
    console.warn(`[market] StreamData: ${id} (${code}) dropped: ${d.log}`);
    const next = new Map(rows);
    next.delete(id);
    setRows(next);
  }


  const spreadOf = (inst: Instrument) => (spreadPips != null ? spreadPips * inst.pip : inst.sim.spread);
  let firstPriceLogged = false;

  function emit(inst: Instrument, st: SymState, bar: SdCandle, tfMs: number) {
    const t = now();
    const key = `${bar.time}:${bar.open}:${bar.high}:${bar.low}:${bar.close}`;
    const same = key === st.lastKey;
    if (same && t - st.lastEmitAt < SAME_EVERY_MS) return;
    const time = same ? st.lastTime : Math.min(t, bar.time + tfMs - 1);
    if (!same && time < st.lastTime) return;
    st.lastKey = key;
    st.lastEmitAt = t;
    st.lastTime = time;
    const bid = Number(bar.close.toFixed(inst.digits));
    const ask = Number((bid + spreadOf(inst)).toFixed(inst.digits));
    st.bid = bid;
    st.ask = ask;
    lastTickAt = t;
    if (!firstPriceLogged) {
      firstPriceLogged = true;
      console.log(`[market] StreamData: first price ${inst.id} ${bid}`);
    }
    const q: Quote = { symbol: inst.id, bid, ask, time };
    for (const l of listeners) l(q);
  }


  let socket: WebSocket | null = null;
  let socketUrl = "";
  let opened = false;
  let ready = false;
  let readySince: number | null = null;
  let connecting = false;
  let lastMessageAt = 0;
  let backoff = RETRY_MS;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let authTimer: ReturnType<typeof setTimeout> | null = null;
  const subscribed = new Set<string>();
  const requested = new Set<string>();
  let limitHit = false;
  let watched: string[] = [];
  let framesLogged = 0;

  const wsCodes = () => [...rows.values()].filter((r) => r.live?.ws !== false).map((r) => r.symbol);
  const send = (s: WebSocket, msg: unknown) => {
    try {
      s.send(JSON.stringify(msg));
    } catch {
    }
  };

  api.onToken((token) => {
    if (socket && opened) send(socket, { op: "auth", token });
  });

  async function connect() {
    if (stopped || socket || connecting || retryTimer || !discovered || !wsCodes().length) return;
    connecting = true;
    let token: string;
    try {
      token = await api.accessToken();
    } catch (e) {
      connecting = false;
      fail(e);
      scheduleReconnect(retryOf(e));
      return;
    }
    connecting = false;
    if (stopped || socket) return;
    const url = api.wsUrl();
    let s: WebSocket;
    try {
      s = openSocket(url);
    } catch (e) {
      fail({ log: `StreamData: cannot open ${url}: ${(e as Error).message}`, fa: "اتصال وب‌سوکت استریم‌دیتا باز نشد." }, "ws");
      api.rotate();
      scheduleReconnect();
      return;
    }
    socket = s;
    socketUrl = url;
    opened = false;
    ready = false;
    subscribed.clear();
    requested.clear();
    try {
      s.binaryType = "arraybuffer";
    } catch {
    }
    s.onopen = () => {
      if (socket !== s) return;
      opened = true;
      lastMessageAt = now();
      send(s, { op: "auth", token });
      authTimer = setTimeout(() => {
        if (socket !== s || ready) return;
        fail({ log: "StreamData: the WebSocket did not answer the login in 10 s; reconnecting", fa: "وب‌سوکت استریم‌دیتا به ورود پاسخ نداد؛ دوباره وصل می‌شود." }, "ws");
        s.close();
        gone(s);
      }, AUTH_WAIT_MS);
    };
    s.onmessage = (ev) => {
      const data: unknown = ev.data;
      if (typeof data === "string") onFrame(s, data);
      else void frameText(data).then((text) => socket === s && onFrame(s, text), () => undefined);
    };
    s.onclose = (ev) => gone(s, (ev as CloseEvent | undefined)?.code, (ev as CloseEvent | undefined)?.reason);
    s.onerror = () => {
      if (s.readyState !== 1) gone(s);
    };
  }

  function gone(s: WebSocket, code?: number, reason?: string) {
    if (socket !== s) return;
    if (authTimer) clearTimeout(authTimer);
    authTimer = null;
    const wasOpen = opened;
    const wasReady = ready;
    socket = null;
    opened = false;
    ready = false;
    readySince = null;
    subscribed.clear();
    requested.clear();
    if (stopped) return;
    let wait = backoff;
    const host = (() => {
      try {
        return new URL(socketUrl).host;
      } catch {
        return socketUrl;
      }
    })();
    if (code === 4401) {
      api.invalidate();
      wait = 1_000;
    } else if (code === 4403) {
      fail(
        {
          log: "StreamData: the WebSocket was refused (4403: IP not registered, key or account disabled, subscription expired or service off)",
          fa: "دسترسی وب‌سوکت استریم‌دیتا رد شد (IP ثبت نشده، کلید یا حساب غیرفعال، اشتراک تمام‌شده یا سرویس خاموش).",
        },
        "ws",
      );
      api.invalidate();
      wait = 5 * 60_000;
    } else if (code === 4429) {
      fail(new StreamdataError("too_many_connections", 429), "ws");
      wait = 60_000;
    } else if (code === 1013) {
      fail({ log: "StreamData: the server closed the WebSocket because this server read too slowly (1013); reconnecting", fa: "استریم‌دیتا اتصال را به‌دلیل کندی بست؛ دوباره وصل می‌شود." }, "ws");
    } else if (!wasOpen) {
      const failed = `StreamData: cannot connect to ${host}`;
      fail({ log: failed, fa: `اتصال وب‌سوکت به ${host} برقرار نشد؛ قیمت‌ها فعلاً از REST گرفته می‌شود.` }, "ws");
      api.rotate();
      if (diagnose) {
        diagnose(socketUrl).then(
          (why) => {
            if (error?.log !== failed) return;
            error = { ...error, log: `${failed}: ${why}` };
            console.warn(`[market] ${error.log}`);
          },
          () => undefined,
        );
      }
    } else if (wasReady) {
      console.warn(`[market] StreamData: the WebSocket closed (${code ?? "no code"}${reason ? `: ${reason}` : ""}); reconnecting`);
    }
    startRestLive();
    scheduleReconnect(wait);
  }

  function scheduleReconnect(ms = backoff) {
    if (stopped || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, ms);
    retryTimer.unref?.();
    backoff = Math.min(Math.max(backoff * 2, RETRY_MS), MAX_RETRY_MS);
  }

  function onFrame(s: WebSocket, raw: string) {
    lastMessageAt = now();
    if (framesLogged < 3) {
      framesLogged++;
      console.log(`[market] StreamData frame: ${raw.replace(/\s+/g, " ").slice(0, 300)}`);
    }
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m !== "object") return;
    if (typeof m.op === "string") onControl(s, m);
    else if (typeof m.s === "string") onCandle(m);
  }

  function onControl(s: WebSocket, m: Record<string, unknown>) {
    switch (m.op) {
      case "ready":
        if (!ready) {
          ready = true;
          readySince = now();
          backoff = RETRY_MS;
          if (authTimer) clearTimeout(authTimer);
          authTimer = null;
          error = null;
          stopRestLive();
          console.log(`[market] StreamData: WebSocket ready on ${new URL(socketUrl).host}`);
        }
        syncSubscriptions();
        return;
      case "subscribed": {
        const fresh = subscribed.size === 0;
        for (const c of asList(m.symbols)) {
          subscribed.add(c);
          requested.delete(c);
        }
        const errors = Array.isArray(m.errors) ? (m.errors as { symbol?: string; error?: string; code?: string }[]) : [];
        for (const e of errors) {
          if (typeof e?.symbol !== "string") continue;
          requested.delete(e.symbol);
          if (e.error === "symbol_limit") {
            if (!limitHit) console.warn(`[market] ${describeStreamdataError("symbol_limit").log}; only the symbols open on the platform are streamed`);
            limitHit = true;
            const id = symbolOf.get(e.symbol);
            if (id) stateOf(id).note = describeStreamdataError("symbol_limit").fa;
          } else drop(e.symbol, e.error ?? e.code ?? "not_entitled");
        }
        if (fresh && subscribed.size) console.log(`[market] StreamData: streaming ${subscribed.size} symbols`);
        if (limitHit) syncSubscriptions();
        return;
      }
      case "unsubscribed":
        for (const c of asList(m.symbols)) {
          subscribed.delete(c);
          if (m.reason === "not_entitled") drop(c, "not_entitled");
        }
        return;
      case "removed":
        for (const c of asList(m.symbols)) {
          subscribed.delete(c);
          drop(c, "symbol_removed");
        }
        return;
      case "error": {
        const e = (m.error ?? {}) as { code?: string; message?: string };
        const code = String(e.code ?? "error");
        console.warn(`[market] ${describeStreamdataError(code, e.message).log}`);
        if (code === "token_expired" || code === "token_invalid") {
          api.invalidate();
          void api.accessToken().then(
            (token) => socket === s && send(s, { op: "auth", token }),
            (err) => fail(err),
          );
        }
        return;
      }
      default:
        return;
    }
  }

  function onCandle(m: Record<string, unknown>) {
    const id = symbolOf.get(m.s as string);
    const inst = id ? INSTRUMENT_MAP[id] : undefined;
    const bar = readCandle(m);
    if (!id || !inst || !bar) return;
    const tf = TF_OF[String(m.tf ?? "1m")] ?? "1m";
    const st = stateOf(id);
    st.liveAt = now();
    st.candles[tf] = { ...bar, at: now() };
    emit(inst, st, bar, TF_MS[tf]);
  }

  function syncSubscriptions() {
    const s = socket;
    if (!s || !ready) return;
    const live = new Set(wsCodes());
    const watchedCodes = watched.map((id) => rows.get(id)?.symbol).filter((c): c is string => Boolean(c && live.has(c)));
    const desired = limitHit ? watchedCodes : [...new Set([...watchedCodes, ...live])];
    const want = new Set(desired);
    const remove = [...new Set([...subscribed, ...requested])].filter((c) => !want.has(c));
    if (remove.length) {
      send(s, { op: "unsubscribe", tf: "1m", symbols: remove });
      for (const c of remove) {
        subscribed.delete(c);
        requested.delete(c);
      }
    }
    const add = desired.filter((c) => !subscribed.has(c) && !requested.has(c));
    for (let i = 0; i < add.length; i += 1000) {
      const chunk = add.slice(i, i + 1000);
      send(s, { op: "subscribe", tf: "1m", symbols: chunk });
      for (const c of chunk) requested.add(c);
    }
  }

  const keepalive = setInterval(() => {
    const s = socket;
    if (!s || !opened) return;
    if (now() - lastMessageAt > SILENT_MS) {
      fail({ log: "StreamData: nothing on the WebSocket for 60 s; reconnecting", fa: "وب‌سوکت استریم‌دیتا ۶۰ ثانیه ساکت ماند؛ دوباره وصل می‌شود." }, "ws");
      s.close();
      gone(s);
      return;
    }
    if (ready) send(s, { op: "ping" });
  }, PING_MS);
  keepalive.unref?.();


  let candleTimer: ReturnType<typeof setInterval> | null = null;
  let restLiveTimer: ReturnType<typeof setInterval> | null = null;
  let polling = false;

  async function fetchQuotes(ids: string[], tf: Timeframe) {
    let list: QuoteRow[];
    try {
      list = await api.quotes(ids.map((id) => rows.get(id)?.symbol ?? id), SD_TF[tf]);
    } catch (e) {
      if (!ready || !(e instanceof StreamdataError) || e.status !== 0) fail(e);
      return;
    }
    if (error?.from === "api") error = null;
    const t = now();
    for (const q of list) {
      const id = symbolOf.get(q.symbol);
      if (!id) continue;
      const st = stateOf(id);
      if (q.error) {
        st.note = describeStreamdataError(q.error, q.symbol).fa;
        if (q.error === "symbol_removed") drop(q.symbol, q.error);
        continue;
      }
      const bar = readCandle(q);
      if (!bar) continue;
      st.candles[tf] = { ...bar, at: t };
      if (tf === "1m" && t - st.liveAt > WS_FRESH_MS) emit(INSTRUMENT_MAP[id], st, bar, TF_MS["1m"]);
    }
  }

  const restIds = (tf: Timeframe) => [...rows].filter(([, r]) => r.live?.rest !== false && offers(r.live?.timeframes, SD_TF[tf])).map(([id]) => id);
  const chunks = (list: string[]) => Array.from({ length: Math.ceil(list.length / 100) }, (_, i) => list.slice(i * 100, i * 100 + 100));

  async function pollCandles() {
    if (polling || stopped) return;
    polling = true;
    try {
      for (const tf of TIMEFRAMES) {
        const ids = restIds(tf).filter((id) => tf !== "1m" || now() - stateOf(id).liveAt > WS_FRESH_MS);
        for (const chunk of chunks(ids)) await fetchQuotes(chunk, tf);
      }
    } finally {
      polling = false;
    }
  }

  function startPolling() {
    if (candleTimer || stopped) return;
    void pollCandles();
    candleTimer = setInterval(() => void pollCandles(), CANDLE_POLL_MS);
    candleTimer.unref?.();
    if (!ready) startRestLive();
  }

  function startRestLive() {
    if (restLiveTimer || stopped || !discovered) return;
    restLiveTimer = setInterval(() => {
      if (ready || api.backlog() > 2) return;
      for (const chunk of chunks(restIds("1m"))) void fetchQuotes(chunk, "1m");
    }, REST_LIVE_MS);
    restLiveTimer.unref?.();
  }

  function stopRestLive() {
    if (restLiveTimer) clearInterval(restLiveTimer);
    restLiveTimer = null;
  }


  const historyCache = new Map<string, { at: number; count: number; bars: Promise<SdCandle[]> }>();

  function historySource(inst: Instrument, tf: Timeframe): { code: string; sdTf: SdTimeframe; per: number; max: number } | null {
    const row = rows.get(inst.id);
    const h = row?.history;
    if (!row || !h) return null;
    const sdTf: SdTimeframe = tf === "4h" || tf === "1D" ? "1h" : SD_TF[tf];
    if (!offers(h.timeframes, sdTf)) return null;
    return { code: row.symbol, sdTf, per: TF_MS[tf] / TF_MS[TF_OF[sdTf]], max: h.max_countback && h.max_countback > 0 ? h.max_countback : 5000 };
  }

  if (apiKey) setTimeout(() => void discover(), opts.startDelayMs ?? 1_000).unref?.();
  if (!apiKey) error = { log: "StreamData: STREAMDATA_API_KEY is not set", fa: "کلید STREAMDATA_API_KEY تنظیم نشده است.", from: "api" };

  return {
    id: "streamdata",
    live: true,
    supports: (inst) => rows.has(inst.id),
    hasHistory: (inst, tf) => historySource(inst, tf) !== null,
    async history(inst, tf, count) {
      const src = historySource(inst, tf);
      if (!src) return [];
      const need = Math.min(src.max, Math.ceil(count * src.per) + src.per);
      const key = `${src.code}:${src.sdTf}`;
      let hit = historyCache.get(key);
      if (!hit || now() - hit.at > HISTORY_TTL_MS || hit.count < need) {
        const fresh = { at: now(), count: need, bars: api.history(src.code, src.sdTf, need) };
        historyCache.set(key, fresh);
        fresh.bars.catch(() => historyCache.get(key) === fresh && historyCache.delete(key));
        hit = fresh;
      }
      const bars = await hit.bars;
      const out = src.per > 1 ? aggregate(bars, tf, inst.group) : bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close }));
      return out.slice(-count);
    },
    lastCandle(inst, tf) {
      const c = states.get(inst.id)?.candles[tf];
      if (!c || now() - c.at > CANDLE_FRESH_MS) return null;
      return { time: c.time, open: c.open, high: c.high, low: c.low, close: c.close };
    },
    setSymbols(list) {
      watched = [...new Set(list)];
      syncSubscriptions();
    },
    onQuote: (l) => void listeners.push(l),
    onSymbolsChanged: (l) => void changeListeners.push(l),
    status: (): FeedStatus => ({
      id: "streamdata",
      connected: ready,
      lastTickAt,
      error: error?.log ?? (discovered && !ready ? "StreamData: the WebSocket is not connected; prices come over REST" : null),
    }),
    details(): StreamdataDetails {
      const t = now();
      return {
        configured: Boolean(apiKey),
        endpoint: discovered || error ? api.endpoint() : null,
        live: ready ? "websocket" : [...states.values()].some((s) => s.lastEmitAt && t - s.lastEmitAt < 30_000) ? "rest" : "down",
        readySince,
        error: error ? { log: error.log, fa: error.fa } : null,
        planSymbols,
        missing,
        symbols: [...rows].map(([id, r]) => {
          const st = states.get(id);
          return {
            symbol: id,
            code: r.symbol,
            ws: r.live?.ws !== false,
            history: Boolean(r.history),
            bid: st?.bid ?? null,
            ask: st?.ask ?? null,
            time: st?.lastTime || null,
            liveAt: st?.liveAt || null,
            candles: { ...(st?.candles ?? {}) },
            note: st?.note ?? null,
          };
        }),
      };
    },
    stop() {
      stopped = true;
      for (const t of [discoverTimer, retryTimer, authTimer]) if (t) clearTimeout(t);
      clearInterval(keepalive);
      if (candleTimer) clearInterval(candleTimer);
      stopRestLive();
      const s = socket;
      socket = null;
      s?.close();
      api.stop();
    },
  };
}
