import type { Bar } from "@/lib/trading/candles";
import { marketFetch } from "../net";
import { UpstreamError } from "./types";


export const STREAMDATA_ENDPOINTS = ["https://api.ir.streamdata.ir", "https://api.en.streamdata.ir"];

export type SdTimeframe = "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "1d" | "1w" | "1M";

export type SymbolRow = {
  symbol: string;
  market?: string | null;
  exchange?: string | null;
  description?: string | null;
  live: { timeframes?: SdTimeframe[]; ws?: boolean; rest?: boolean } | null;
  history: { timeframes?: SdTimeframe[]; years?: number[]; max_countback?: number } | null;
};

export type QuoteRow = {
  symbol: string;
  tf?: SdTimeframe;
  t?: number;
  o?: string | number | null;
  h?: string | number | null;
  l?: string | number | null;
  c?: string | number | null;
  v?: string | number | null;
  error?: string;
};

export type SdCandle = Bar & { volume?: number };

const MINUTE = 60_000;

export function describeStreamdataError(code: string, detail?: string): { log: string; fa: string; retryMs: number } {
  const said = detail && detail !== code ? ` (${detail})` : "";
  switch (code) {
    case "ip_not_allowed":
      return {
        log: "StreamData: this server's IP address is not registered for the API key; open StreamData's one-time IP registration link from this server, or ask StreamData to register it",
        fa: "IP این سرور در استریم‌دیتا ثبت نشده است. لینک یک‌بارمصرف ثبت IP را که استریم‌دیتا داده، از همین سرور باز کنید یا از استریم‌دیتا بخواهید IP سرور را ثبت کند.",
        retryMs: 5 * MINUTE,
      };
    case "invalid_credentials":
      return { log: "StreamData: the API key is not accepted (check STREAMDATA_API_KEY)", fa: "کلید API استریم‌دیتا پذیرفته نشد؛ STREAMDATA_API_KEY را بررسی کنید.", retryMs: 10 * MINUTE };
    case "credential_disabled":
      return { log: "StreamData: the API key is disabled", fa: "کلید API استریم‌دیتا غیرفعال شده است.", retryMs: 10 * MINUTE };
    case "subscription_expired":
      return { log: "StreamData: the subscription has expired", fa: "اشتراک استریم‌دیتا تمام شده است.", retryMs: 10 * MINUTE };
    case "customer_suspended":
    case "customer_disabled":
      return { log: `StreamData: the account is ${code === "customer_suspended" ? "suspended" : "disabled"}`, fa: "حساب استریم‌دیتا معلق یا غیرفعال است.", retryMs: 10 * MINUTE };
    case "service_disabled":
      return { log: "StreamData: the service is disabled for this plan", fa: "این سرویس در پلن استریم‌دیتا فعال نیست.", retryMs: 10 * MINUTE };
    case "not_entitled_symbol":
    case "not_entitled":
      return { log: `StreamData: symbol not on the plan${said}`, fa: "این نماد در پلن استریم‌دیتا نیست.", retryMs: 10 * MINUTE };
    case "not_entitled_tf":
      return { log: `StreamData: timeframe not on the plan${said}`, fa: "این تایم‌فریم در پلن استریم‌دیتا نیست.", retryMs: 10 * MINUTE };
    case "feature_not_allowed":
    case "year_not_allowed":
    case "countback_exceeded":
      return { log: `StreamData: not allowed by the plan: ${code}${said}`, fa: "پلن استریم‌دیتا این درخواست را اجازه نمی‌دهد.", retryMs: 10 * MINUTE };
    case "symbol_removed":
      return { log: `StreamData: symbol removed from the catalogue${said}`, fa: "این نماد از کاتالوگ استریم‌دیتا حذف شده است.", retryMs: 60 * MINUTE };
    case "symbol_limit":
      return { log: `StreamData: the plan's symbol limit is reached${said}`, fa: "سقف تعداد نماد پلن استریم‌دیتا پر شده است.", retryMs: MINUTE };
    case "rate_limited":
      return { log: "StreamData: too many requests for the plan; waiting", fa: "تعداد درخواست‌ها از سقف پلن بیشتر شد؛ کمی بعد دوباره تلاش می‌شود.", retryMs: MINUTE };
    case "too_many_connections":
      return { log: "StreamData: more connections than the plan allows", fa: "تعداد اتصال‌ها از سقف پلن استریم‌دیتا بیشتر است (شاید سرور دیگری با همین کلید وصل است).", retryMs: MINUTE };
    case "token_expired":
    case "token_invalid":
    case "refresh_reused":
      return { log: `StreamData: ${code}; logging in again`, fa: "نشست استریم‌دیتا منقضی شد؛ دوباره وارد می‌شود.", retryMs: 2_000 };
    case "upstream_unavailable":
    case "service_unavailable":
    case "internal_error":
      return { log: `StreamData: the service is unavailable right now (${code})`, fa: "سرور استریم‌دیتا موقتاً در دسترس نیست؛ خودکار دوباره تلاش می‌شود.", retryMs: 15_000 };
    default:
      return { log: `StreamData: ${code}${said}`, fa: `خطای استریم‌دیتا: ${code}`, retryMs: 15_000 };
  }
}

export class StreamdataError extends UpstreamError {
  readonly fa: string;
  readonly retryMs: number;
  constructor(
    readonly code: string,
    status: number,
    detail?: string,
    retryAfterMs?: number,
  ) {
    const d = code === "network" ? { log: `StreamData: ${detail}`, fa: `ارتباط با سرور استریم‌دیتا برقرار نشد (${detail}).`, retryMs: 15_000 } : describeStreamdataError(code, detail);
    super(d.log, status);
    this.name = "UpstreamError";
    this.fa = d.fa;
    this.retryMs = retryAfterMs ?? d.retryMs;
  }
}

const BLOCKING = new Set(["ip_not_allowed", "invalid_credentials", "credential_disabled", "subscription_expired", "customer_suspended", "customer_disabled", "service_disabled"]);
const TOKEN_CODES = new Set(["token_expired", "token_invalid", "refresh_reused"]);

const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
export const msOf = (t: unknown) => {
  const n = num(t);
  return Number.isFinite(n) && n > 0 ? (n < 1e12 ? n * 1000 : n) : 0;
};

export function readCandle(m: { t?: unknown; o?: unknown; h?: unknown; l?: unknown; c?: unknown; v?: unknown }): SdCandle | null {
  const close = num(m.c);
  const time = msOf(m.t);
  if (!(close > 0) || !time) return null;
  const open = num(m.o) > 0 ? num(m.o) : close;
  const high = Math.max(num(m.h) > 0 ? num(m.h) : close, open, close);
  const low = Math.min(num(m.l) > 0 ? num(m.l) : close, open, close);
  const volume = num(m.v);
  return { time, open, high, low, close, ...(Number.isFinite(volume) ? { volume } : {}) };
}

function networkReason(e: unknown, timeoutMs: number): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string; errors?: { code?: string; message?: string }[] } };
  if (err?.name === "AbortError" || err?.name === "TimeoutError") return `no answer in ${Math.round(timeoutMs / 1000)} s`;
  const inner = err?.cause?.errors?.[0] ?? err?.cause;
  return [inner?.code, inner?.message ?? err?.message].filter(Boolean).join(": ").replace(/\s+/g, " ").trim() || String(e);
}

export type StreamdataApiOptions = {
  apiKey: string;
  endpoints?: string[];
  viaProxy?: boolean;
  timeoutMs?: number;
  now?: () => number;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  gapMs?: number;
};

type Tokens = { access: string; accessUntil: number; renewBefore: number; refresh: string; refreshUntil: number };

export type StreamdataApi = ReturnType<typeof createStreamdataApi>;

export function createStreamdataApi(opts: StreamdataApiOptions) {
  const endpoints = (opts.endpoints?.length ? opts.endpoints : STREAMDATA_ENDPOINTS).map((e) => e.trim().replace(/\/+$/, "")).filter(Boolean);
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const mask = (s: string) => (opts.apiKey ? s.split(opts.apiKey).join("***") : s);
  let current = 0;
  let stopped = false;


  async function send(base: string, path: string, init: RequestInit): Promise<Response> {
    const url = `${base}${path}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const go = opts.fetchImpl ?? (opts.viaProxy ? marketFetch : fetch);
      return await go(url, { ...init, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async function call(path: string, init: RequestInit): Promise<unknown> {
    const order = [current, ...endpoints.map((_, i) => i).filter((i) => i !== current)];
    let failure: StreamdataError | null = null;
    for (const i of order) {
      let res: Response;
      try {
        res = await send(endpoints[i], path, init);
      } catch (e) {
        failure = new StreamdataError("network", 0, `${hostOf(endpoints[i])}: ${mask(networkReason(e, timeoutMs))}`);
        continue;
      }
      noteLimits(res);
      const text = await res.text().catch(() => "");
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
      }
      const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
      if (res.status >= 500) {
        failure = new StreamdataError(err?.code ?? "service_unavailable", res.status, `${hostOf(endpoints[i])}: HTTP ${res.status}`);
        continue;
      }
      if (i !== current) {
        console.warn(`[market] StreamData: ${hostOf(endpoints[current])} did not answer (${failure?.message ?? "error"}); using ${hostOf(endpoints[i])}`);
        current = i;
      }
      if (!res.ok) {
        const retryAfter = Number(res.headers.get("retry-after"));
        throw new StreamdataError(err?.code ?? `http_${res.status}`, res.status, err?.message ?? (text ? mask(text.replace(/\s+/g, " ").slice(0, 120)) : undefined), retryAfter > 0 ? retryAfter * 1000 : undefined);
      }
      if (body === null) throw new StreamdataError("bad_reply", res.status, `not JSON: "${mask(text.replace(/\s+/g, " ").slice(0, 120))}"`);
      return body;
    }
    throw failure ?? new StreamdataError("network", 0, "no server configured (STREAMDATA_ENDPOINTS)");
  }


  let gapMs = opts.gapMs ?? 2_100;
  let nextAt = 0;
  let pausedUntil = 0;
  let limit: { perMinute: number; remaining: number } | null = null;
  type Job = { high: boolean; run: () => void };
  const queue: Job[] = [];
  let pumpTimer: ReturnType<typeof setTimeout> | null = null;

  function noteLimits(res: Response) {
    const per = Number(res.headers.get("x-ratelimit-limit"));
    const remaining = Number(res.headers.get("x-ratelimit-remaining"));
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    if (per > 0) {
      limit = { perMinute: per, remaining: Number.isFinite(remaining) ? remaining : per };
      if (!opts.gapMs) gapMs = Math.ceil(60_000 / per) + 100;
      if (remaining === 0 && reset > 0) pausedUntil = Math.max(pausedUntil, msOf(reset));
    }
    if (res.status === 429) {
      const after = Number(res.headers.get("retry-after"));
      pausedUntil = Math.max(pausedUntil, now() + (after > 0 ? after * 1000 : 60_000));
    }
  }

  function pump() {
    if (pumpTimer || stopped) return;
    const job = queue[0];
    if (!job) return;
    const wait = Math.max(nextAt, pausedUntil) - now();
    if (wait > 0) {
      pumpTimer = setTimeout(() => {
        pumpTimer = null;
        pump();
      }, wait);
      pumpTimer.unref?.();
      return;
    }
    queue.shift();
    nextAt = now() + gapMs;
    job.run();
    pump();
  }

  function paced<T>(fn: () => Promise<T>, high: boolean): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job: Job = { high, run: () => void fn().then(resolve, reject) };
      const at = high ? queue.findIndex((j) => !j.high) : -1;
      if (at < 0) queue.push(job);
      else queue.splice(at, 0, job);
      pump();
    });
  }

  const backlog = () => queue.length;


  let tokens: Tokens | null = null;
  let obtaining: Promise<string> | null = null;
  let blocked: { until: number; error: StreamdataError } | null = null;
  let authError: StreamdataError | null = null;
  let renewTimer: ReturnType<typeof setTimeout> | null = null;
  const tokenListeners: ((token: string) => void)[] = [];

  function readTokens(body: unknown): Tokens {
    const b = (body ?? {}) as Record<string, unknown>;
    const access = typeof b.access_token === "string" ? b.access_token : "";
    if (!access) throw new StreamdataError("bad_reply", 200, "no access_token in the login reply");
    const life = Math.max(10, num(b.expires_in) || 900) * 1000;
    const refreshLife = Math.max(0, num(b.refresh_expires_in) || 0) * 1000;
    const t = now();
    return {
      access,
      accessUntil: t + life,
      renewBefore: Math.min(MINUTE, life / 2),
      refresh: typeof b.refresh_token === "string" ? b.refresh_token : "",
      refreshUntil: refreshLife ? t + refreshLife : t + life,
    };
  }

  async function obtain(): Promise<string> {
    if (blocked && now() < blocked.until) throw blocked.error;
    const post = (path: string, body: unknown) =>
      paced(() => call(path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) }), true);
    let reply: unknown = null;
    try {
      if (tokens?.refresh && now() < tokens.refreshUntil - 5_000) {
        try {
          reply = await post("/v1/auth/refresh", { refresh_token: tokens.refresh });
        } catch (e) {
          if (!(e instanceof StreamdataError) || !(TOKEN_CODES.has(e.code) || e.status === 401)) throw e;
        }
      }
      reply ??= await post("/v1/auth/token", { api_key: opts.apiKey });
    } catch (e) {
      const err = e instanceof StreamdataError ? e : new StreamdataError("network", 0, mask((e as Error)?.message ?? String(e)));
      tokens = null;
      authError = err;
      if (BLOCKING.has(err.code)) blocked = { until: now() + err.retryMs, error: err };
      throw err;
    }
    tokens = readTokens(reply);
    authError = null;
    blocked = null;
    if (renewTimer) clearTimeout(renewTimer);
    renewTimer = setTimeout(() => void renew(), Math.max(5_000, tokens.accessUntil - tokens.renewBefore - now()));
    renewTimer.unref?.();
    for (const l of tokenListeners) l(tokens.access);
    return tokens.access;
  }

  async function renew() {
    if (stopped) return;
    if (tokens) tokens.accessUntil = Math.min(tokens.accessUntil, now() + tokens.renewBefore);
    await accessToken().catch((e: StreamdataError) => console.warn(`[market] ${e.message}; the token is renewed again on the next request`));
  }

  function accessToken(): Promise<string> {
    if (tokens && now() < tokens.accessUntil - tokens.renewBefore) return Promise.resolve(tokens.access);
    return (obtaining ??= obtain().finally(() => {
      obtaining = null;
    }));
  }

  function invalidate() {
    if (tokens) tokens.accessUntil = 0;
  }

  async function get(path: string, params: Record<string, string>, high: boolean, retried = false): Promise<unknown> {
    const token = await accessToken();
    const q = new URLSearchParams(params).toString();
    try {
      return await paced(() => call(`${path}${q ? `?${q}` : ""}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } }), high);
    } catch (e) {
      if (!retried && e instanceof StreamdataError && TOKEN_CODES.has(e.code)) {
        invalidate();
        return get(path, params, high, true);
      }
      throw e;
    }
  }

  const hostOf = (base: string) => {
    try {
      return new URL(base).host;
    } catch {
      return base;
    }
  };

  return {
    accessToken,
    invalidate,
    onToken: (l: (token: string) => void) => void tokenListeners.push(l),
    endpoint: () => endpoints[current],
    wsUrl: () => `${endpoints[current].replace(/^http/i, "ws")}/v1/stream`,
    rotate() {
      if (endpoints.length > 1) current = (current + 1) % endpoints.length;
    },
    backlog,
    authError: () => authError,
    limit: () => limit,

    async symbols(): Promise<{ symbols: SymbolRow[]; endpoints: string[] }> {
      const body = (await get("/v1/symbols", {}, true)) as { symbols?: SymbolRow[]; endpoints?: string[] };
      for (const e of body?.endpoints ?? []) {
        const base = String(e).trim().replace(/\/+$/, "");
        if (/^https?:\/\//i.test(base) && !endpoints.includes(base)) endpoints.push(base);
      }
      return { symbols: Array.isArray(body?.symbols) ? body.symbols.filter((s) => s && typeof s.symbol === "string") : [], endpoints: [...endpoints] };
    },

    async quotes(symbols: string[], tf: SdTimeframe, high = false): Promise<QuoteRow[]> {
      if (symbols.length > 100) throw new Error("StreamData quotes: at most 100 symbols a request");
      const body = (await get("/v1/quotes", { symbols: symbols.join(","), tf }, high)) as { quotes?: QuoteRow[] };
      return Array.isArray(body?.quotes) ? body.quotes : [];
    },

    async history(symbol: string, tf: SdTimeframe, countback: number): Promise<SdCandle[]> {
      const body = (await get("/v1/history", { symbol, tf, countback: String(Math.max(1, Math.floor(countback))) }, true)) as { candles?: unknown[] };
      const byTime = new Map<number, SdCandle>();
      for (const c of Array.isArray(body?.candles) ? body.candles : []) {
        const bar = c && typeof c === "object" ? readCandle(c as Record<string, unknown>) : null;
        if (bar) byTime.set(bar.time, bar);
      }
      return [...byTime.values()].sort((a, b) => a.time - b.time);
    },

    stop() {
      stopped = true;
      if (renewTimer) clearTimeout(renewTimer);
      if (pumpTimer) clearTimeout(pumpTimer);
      queue.length = 0;
    },
  };
}
