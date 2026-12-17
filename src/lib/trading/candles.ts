import type { Group } from "./instruments";


export type Timeframe = "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "1D";
export type Bar = { time: number; open: number; high: number; low: number; close: number };

const MIN = 60_000;
export const TF_MS: Record<Timeframe, number> = {
  "1m": MIN,
  "5m": 5 * MIN,
  "15m": 15 * MIN,
  "30m": 30 * MIN,
  "1h": 60 * MIN,
  "4h": 240 * MIN,
  "1D": 1440 * MIN,
};
export const TIMEFRAMES = Object.keys(TF_MS) as Timeframe[];

export const HISTORY_SPAN_MS = 7 * 1440 * MIN;
export const historyCount = (tf: Timeframe, span = HISTORY_SPAN_MS) => Math.max(600, Math.ceil(span / TF_MS[tf]) + 1);
export const isTimeframe = (v: unknown): v is Timeframe => typeof v === "string" && v in TF_MS;

const nyFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" });
const nyCache = new Map<number, number>();

export function nyOffset(t: number): number {
  const hour = Math.floor(t / 3_600_000);
  const hit = nyCache.get(hour);
  if (hit !== undefined) return hit;
  const name = nyFmt.formatToParts(t).find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  const m = /GMT([+-]\d+)(?::(\d+))?/.exec(name);
  const off = m ? (Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] ?? 0)) * MIN : -5 * 60 * MIN;
  if (nyCache.size > 5000) nyCache.clear();
  nyCache.set(hour, off);
  return off;
}

export function bucketStart(tf: Timeframe, t: number, group: Group): number {
  const ms = TF_MS[tf];
  if (ms < TF_MS["4h"] || group === "crypto") return Math.floor(t / ms) * ms;
  const shift = nyOffset(t) + 7 * 60 * MIN;
  return Math.floor((t + shift) / ms) * ms - shift;
}

export function aggregate(bars: Bar[], tf: Timeframe, group: Group): Bar[] {
  if (tf === "1m") return bars.map((b) => ({ ...b }));
  const out: Bar[] = [];
  for (const b of bars) {
    const start = bucketStart(tf, b.time, group);
    const last = out[out.length - 1];
    if (last && last.time === start) {
      if (b.high > last.high) last.high = b.high;
      if (b.low < last.low) last.low = b.low;
      last.close = b.close;
    } else {
      out.push({ time: start, open: b.open, high: b.high, low: b.low, close: b.close });
    }
  }
  return out;
}

export function mergeBar(candles: Bar[], bar: Bar, tf: Timeframe, group: Group): Bar | null {
  const start = bucketStart(tf, bar.time, group);
  const last = candles[candles.length - 1];
  if (last && start < last.time) return null;
  if (last && last.time === start) {
    if (bar.high > last.high) last.high = bar.high;
    if (bar.low < last.low) last.low = bar.low;
    last.close = bar.close;
    return last;
  }
  const next = { time: start, open: bar.open, high: bar.high, low: bar.low, close: bar.close };
  candles.push(next);
  return next;
}

export function mergeHistory(cached: Bar[], history: Bar[], live: Bar[], limit: number): Bar[] {
  const byTime = new Map(cached.map((bar) => [bar.time, bar]));
  for (const bar of history) byTime.set(bar.time, bar);
  for (const bar of live) {
    const prior = byTime.get(bar.time);
    byTime.set(bar.time, prior ? {
      ...prior,
      high: Math.max(prior.high, bar.high),
      low: Math.min(prior.low, bar.low),
      close: bar.close,
    } : bar);
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time).slice(-limit);
}
