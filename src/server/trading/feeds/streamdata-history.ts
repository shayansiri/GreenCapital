import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { aggregate, type Bar, type Timeframe } from "@/lib/trading/candles";
import type { Instrument } from "@/lib/trading/instruments";
import { fetchWithTimeout, UpstreamError } from "./types";


const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const STREAMDATA_HISTORY_SPAN_MS = 28 * DAY;
const MINUTE_KEEP_MS = STREAMDATA_HISTORY_SPAN_MS + DAY;
const HOUR_KEEP_MS = 150 * DAY;
const PAGE_BARS = 2000;
const MIN_PAGE_BARS = 100;
const REQUEST_GAP_MS = 2_100;
const SYNC_EVERY_MS = 60_000;
const RETRY_AFTER_FAIL_MS = 15_000;
const MAX_RETRY_AFTER_FAIL_MS = 5 * MINUTE;
const RATE_LIMIT_WAIT_MS = 60_000;
const MAX_REQUESTS_PER_SYNC = 150;
const TOKEN_RETRY_MS = 5 * MINUTE;

export function streamdataError(code: string): { message: string; retryMs: number } {
  if (/invalid_token/i.test(code)) return { message: "StreamData: token invalid (check STREAMDATA_TOKEN)", retryMs: TOKEN_RETRY_MS };
  if (/invalid_symbol|symbol_not_found/i.test(code)) return { message: `StreamData: symbol not found (${code}); check STREAMDATA_SYMBOLS`, retryMs: TOKEN_RETRY_MS };
  if (/rate_limit/i.test(code)) return { message: "StreamData: too many requests or connections (5 per token)", retryMs: 60_000 };
  if (/missing_parameters/i.test(code)) return { message: "StreamData: request is missing a parameter", retryMs: TOKEN_RETRY_MS };
  return { message: `StreamData: ${code}`, retryMs: 3_000 };
}

const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);

export function parseUdfHistory(body: unknown): Bar[] {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.s === "no_data") return [];
  if (b.s === "error") {
    const code = String(b.errmsg ?? b.error ?? "server_error");
    throw new UpstreamError(streamdataError(code).message, /rate_limit/i.test(code) ? 429 : 0);
  }
  if (b.s !== "ok" || !Array.isArray(b.t)) throw new UpstreamError("StreamData history: unexpected reply");
  const [t, o, h, l, c] = [b.t, b.o, b.h, b.l, b.c].map((a) => (Array.isArray(a) ? a : [])) as unknown[][];
  const byTime = new Map<number, Bar>();
  for (let i = 0; i < t.length; i++) {
    const sec = num(t[i]);
    const close = num(c[i]);
    if (!Number.isFinite(sec) || !(close > 0)) continue;
    const open = num(o[i]) > 0 ? num(o[i]) : close;
    const high = Math.max(num(h[i]) > 0 ? num(h[i]) : close, open, close);
    const low = Math.min(num(l[i]) > 0 ? num(l[i]) : close, open, close);
    const time = sec < 1e12 ? sec * 1000 : sec;
    byTime.set(time, { time, open, high, low, close });
  }
  return [...byTime.values()].sort((x, y) => x.time - y.time);
}

export function networkReason(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string; errors?: { code?: string; message?: string }[] } };
  if (err?.name === "AbortError") return "no answer in time";
  const cause = err?.cause;
  const inner = cause?.errors?.[0] ?? cause;
  const detail = [inner?.code ?? cause?.code, inner?.message ?? cause?.message]
    .filter(Boolean)
    .join(": ")
    .replace(/\s+/g, " ")
    .trim();
  const base = err?.message ?? String(e);
  return detail ? `${base} (${detail})` : base;
}

export class BadReply extends UpstreamError {}

const snippet = (text: string) =>
  text
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);

type Resolution = "1" | "60";

type Series = {
  symbol: string;
  code: string;
  resolution: Resolution;
  step: number;
  keepMs: number;
  bars: Bar[];
  ready: Promise<void> | null;
  lastSync: number;
  nextTry: number;
  lastError: unknown;
  failures: number;
  olderTried: boolean;
  logged: boolean;
  syncing: Promise<void> | null;
};

export type StreamdataHistoryOptions = {
  apiUrl: string;
  token: string;
  dir: string;
  viaProxy?: boolean;
  timeoutMs?: number;
  now?: () => number;
  fetchImpl?: (url: string) => Promise<Response>;
  gapMs?: number;
  rateLimitWaitMs?: number;
};

export const seriesFor = (tf: Timeframe): Resolution => (tf === "1m" || tf === "5m" || tf === "15m" || tf === "30m" ? "1" : "60");

export function createStreamdataHistory(opts: StreamdataHistoryOptions) {
  const apiUrl = opts.apiUrl.replace(/\/$/, "");
  const httpUrl = /^https:\/\//i.test(apiUrl) ? `http://${apiUrl.slice("https://".length)}` : null;
  let base = apiUrl;
  const token = opts.token;
  const now = opts.now ?? Date.now;
  const gapMs = opts.gapMs ?? REQUEST_GAP_MS;
  const rateLimitWaitMs = opts.rateLimitWaitMs ?? RATE_LIMIT_WAIT_MS;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const series = new Map<string, Series>();
  const mask = (s: string) => (token ? s.split(token).join("***") : s);
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  async function get(url: string): Promise<Response> {
    if (opts.fetchImpl) return opts.fetchImpl(url);
    if (opts.viaProxy) return fetchWithTimeout(url, timeoutMs);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    } finally {
      clearTimeout(timer);
    }
  }

  let gate: Promise<unknown> = Promise.resolve();
  let lastAt = -Infinity;
  function throttled<T>(fn: () => Promise<T>): Promise<T> {
    const run = gate.then(async () => {
      const wait = lastAt + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastAt = Date.now();
      return fn();
    });
    gate = run.catch(() => undefined);
    return run;
  }

  let omitCountback = false;
  let triedWithoutCountback = false;

  async function request(code: string, resolution: Resolution, from: number, to: number, countback: number, retried = false): Promise<Bar[]> {
    const params = (withCountback: boolean) => {
      const q = new URLSearchParams({ symbol: code, resolution, from: String(Math.floor(from / 1000)), to: String(Math.floor(to / 1000)) });
      if (withCountback) q.set("countback", String(countback));
      return q;
    };
    const attempt = async (root: string, q: URLSearchParams) => {
      const res = await get(`${root}/${encodeURIComponent(token)}/history?${q}`);
      if (res.status === 429) throw new UpstreamError("StreamData: too many requests", 429);
      const text = await res.text();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        throw new BadReply(`StreamData history: HTTP ${res.status}, not data: "${mask(snippet(text)) || "(empty)"}"`, res.status);
      }
      if (!res.ok && (body as { s?: unknown } | null)?.s !== "error") {
        throw new UpstreamError(`StreamData history: HTTP ${res.status}: ${mask(snippet(text))}`, res.status);
      }
      return parseUdfHistory(body);
    };
    const reach = async (q: URLSearchParams) => {
      try {
        return await attempt(base, q);
      } catch (e) {
        if (e instanceof UpstreamError || !httpUrl || base === httpUrl) throw e;
        const reason = mask(networkReason(e));
        try {
          const list = await attempt(httpUrl, q);
          base = httpUrl;
          console.warn(`[market] StreamData history: ${new URL(apiUrl).host} cannot be reached over HTTPS (${reason}); using HTTP`);
          return list;
        } catch (e2) {
          if (e2 instanceof UpstreamError && e2.status !== 404) base = httpUrl;
          if (e2 instanceof UpstreamError) throw e2;
          throw new UpstreamError(`StreamData history: HTTPS: ${reason}; HTTP: ${mask(networkReason(e2))}`);
        }
      }
    };
    let bars: Bar[];
    try {
      bars = await throttled(async () => {
        try {
          return await reach(params(!omitCountback));
        } catch (e) {
          if (!(e instanceof BadReply) || omitCountback || triedWithoutCountback) throw e;
          triedWithoutCountback = true;
          const list = await reach(params(false));
          omitCountback = true;
          console.warn(`[market] StreamData history: requests with countback got ${e.message}; asking without countback, as the API's example does`);
          return list;
        }
      });
    } catch (e) {
      const err = e instanceof UpstreamError ? e : new UpstreamError(`StreamData history: ${mask(networkReason(e))}`);
      if (err.status === 429 && !retried) {
        console.warn(`[market] StreamData history: rate limit reached; waiting ${Math.round(rateLimitWaitMs / 1000)} s`);
        await sleep(rateLimitWaitMs);
        return request(code, resolution, from, to, countback, true);
      }
      err.message = mask(err.message);
      throw err;
    }
    return bars;
  }

  let pageBars = PAGE_BARS;
  let mostInReply = 0;

  async function fetchRange(s: Series, from: number, to: number): Promise<{ bars: Bar[]; requests: number }> {
    const got = new Map<number, Bar>();
    const ranges: [number, number][] = [[from, to]];
    const gap = Math.max(6 * HOUR, 3 * s.step);
    let requests = 0;
    while (ranges.length && requests < MAX_REQUESTS_PER_SYNC) {
      const [f, t] = ranges.pop()!;
      if (t < f) continue;
      const w = Math.max(f, t - (pageBars - 1) * s.step);
      const countback = Math.max(1, Math.round((t - w) / s.step) + 1);
      requests++;
      let list: Bar[];
      try {
        list = await request(s.code, s.resolution, w, t, countback);
      } catch (e) {
        if (e instanceof BadReply && pageBars > MIN_PAGE_BARS) {
          pageBars = Math.max(MIN_PAGE_BARS, Math.floor(pageBars / 4));
          console.warn(`[market] StreamData history: ${e.message}; asking for ${pageBars} candles at a time`);
          ranges.push([f, t]);
          continue;
        }
        throw e;
      }
      if (w > f) ranges.push([f, w - s.step]);
      if (!list.length) {
        const back = Math.min(countback, mostInReply || countback) * s.step;
        if (t - back >= w) ranges.push([w, t - back]);
        continue;
      }
      let added = 0;
      for (const b of list) {
        if (!got.has(b.time)) added++;
        got.set(b.time, b);
      }
      const oldest = list[0].time;
      const newest = list[list.length - 1].time;
      mostInReply = Math.max(mostInReply, list.length);
      const full = list.length >= countback || (list.length >= mostInReply && list.length >= 50);
      if (added && (newest < t - gap || (full && newest < t))) ranges.push([newest + s.step, t]);
      if (oldest > w + gap || (full && oldest > w)) ranges.push([w, oldest - s.step]);
    }
    return { bars: [...got.values()].sort((a, b) => a.time - b.time), requests };
  }

  const fileOf = (s: Series) => path.join(/*turbopackIgnore: true*/ path.resolve(/*turbopackIgnore: true*/ opts.dir), "streamdata", `${s.symbol}-${s.resolution}.json`);

  async function load(s: Series) {
    try {
      const saved = JSON.parse(await readFile(/*turbopackIgnore: true*/ fileOf(s), "utf8")) as { code?: string; resolution?: string; bars?: Bar[] };
      if (saved.code === s.code && saved.resolution === s.resolution && Array.isArray(saved.bars)) s.bars = saved.bars;
    } catch {
    }
  }

  async function save(s: Series) {
    const file = fileOf(s);
    await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
    await writeFile(/*turbopackIgnore: true*/ `${file}.tmp`, JSON.stringify({ code: s.code, resolution: s.resolution, bars: s.bars }));
    await rename(/*turbopackIgnore: true*/ `${file}.tmp`, file);
  }

  async function sync(s: Series) {
    const t = now();
    const start = t - s.keepMs;
    let bars = s.bars.filter((b) => b.time >= start);
    let requests = 0;
    if (!bars.length) {
      const r = await fetchRange(s, start, t);
      bars = r.bars;
      requests += r.requests;
    } else {
      if (!s.olderTried && bars[0].time > start + 3 * DAY) {
        s.olderTried = true;
        const r = await fetchRange(s, start, bars[0].time - s.step);
        bars = [...r.bars.filter((b) => b.time < bars[0].time), ...bars];
        requests += r.requests;
      }
      const from = bars[bars.length - 1].time;
      const r = await fetchRange(s, from, t);
      requests += r.requests;
      const fresh = r.bars.filter((b) => b.time >= from);
      if (fresh.length) bars = [...bars.filter((b) => b.time < from), ...fresh];
    }
    s.bars = bars;
    s.lastSync = t;
    s.lastError = null;
    s.failures = 0;
    if (!s.logged && bars.length) {
      s.logged = true;
      const first = new Date(bars[0].time).toISOString().slice(0, 10);
      console.log(`[market] StreamData history: ${s.code} ${s.resolution === "1" ? "1m" : "1h"}, ${bars.length} candles from ${first} (${requests} requests)`);
    }
    await save(s).catch((e) => console.warn(`[market] StreamData history: cannot save ${s.code}: ${(e as Error).message}`));
  }

  function seriesOf(symbol: string, code: string, resolution: Resolution): Series {
    const key = `${symbol}:${resolution}`;
    let s = series.get(key);
    if (!s || s.code !== code) {
      s = {
        symbol,
        code,
        resolution,
        step: resolution === "1" ? MINUTE : HOUR,
        keepMs: resolution === "1" ? MINUTE_KEEP_MS : HOUR_KEEP_MS,
        bars: [],
        ready: null,
        lastSync: 0,
        nextTry: 0,
        lastError: null,
        failures: 0,
        olderTried: false,
        logged: false,
        syncing: null,
      };
      series.set(key, s);
    }
    return s;
  }

  async function ensure(s: Series): Promise<void> {
    await (s.ready ??= load(s));
    if (s.syncing) return s.syncing;
    const t = now();
    if (s.bars.length && t - s.lastSync < SYNC_EVERY_MS) return;
    if (t < s.nextTry) {
      if (s.bars.length) return;
      throw s.lastError;
    }
    s.syncing = sync(s)
      .catch((e: unknown) => {
        s.lastError = e;
        s.failures++;
        const wait = Math.min(RETRY_AFTER_FAIL_MS * 2 ** (s.failures - 1), MAX_RETRY_AFTER_FAIL_MS);
        s.nextTry = now() + wait;
        const what = `${s.code} ${s.resolution === "1" ? "1m" : "1h"}`;
        console.warn(
          `[market] StreamData history: ${what} ${s.bars.length ? "update failed, showing saved candles" : "not loaded"}; next try in ${Math.round(wait / 1000)} s (${(e as Error)?.message ?? e})`,
        );
        if (!s.bars.length) throw e;
      })
      .finally(() => {
        s.syncing = null;
      });
    return s.syncing;
  }

  return {
    async bars(inst: Instrument, code: string, tf: Timeframe, count: number): Promise<Bar[]> {
      const s = seriesOf(inst.id, code, seriesFor(tf));
      await ensure(s);
      return aggregate(s.bars, tf, inst.group).slice(-count);
    },
    async warm(codes: Record<string, string>) {
      for (const [symbol, code] of Object.entries(codes)) {
        for (const resolution of ["1", "60"] as const) {
          await ensure(seriesOf(symbol, code, resolution)).catch(() => undefined);
        }
      }
    },
  };
}
