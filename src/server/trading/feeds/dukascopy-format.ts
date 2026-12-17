import type { Bar } from "@/lib/trading/candles";
import { lzmaDecompress } from "./lzma";
import { UpstreamError } from "./types";


export function dukascopyCode(name: string): string {
  const m = /^(.+?)(IDX|CMD)([A-Z]{3})$/.exec(name);
  return m ? `${m[1]}.${m[2]}-${m[3]}` : `${name.slice(0, 3)}-${name.slice(3)}`;
}

function decimalsOf(multiplier: number): number {
  const [coef, exp = "0"] = multiplier.toString().toLowerCase().split("e");
  return Math.max(0, (coef.split(".")[1]?.length ?? 0) - Number(exp));
}

const isNums = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x));
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const invalid = () => new UpstreamError("Dukascopy API: invalid reply");

export type Tick = { time: number; bid: number; ask: number };

export function parseApiTicks(data: unknown, fallbackSpread: number): Tick[] {
  const d = data as Record<string, unknown> | null;
  const n = Array.isArray(d?.times) ? d.times.length : -1;
  if (!d || n < 0 || !num(d.timestamp)) throw invalid();
  if (n === 0) return [];
  if (!num(d.multiplier) || d.multiplier <= 0 || !num(d.bid) || !isNums(d.times, n) || !isNums(d.bids, n)) throw invalid();
  const mult = d.multiplier;
  const scale = decimalsOf(mult);
  const hasAsk = num(d.ask) && isNums(d.asks, n);
  const times = d.times;
  const bids = d.bids;
  const asks = hasAsk ? (d.asks as number[]) : null;
  let t = d.timestamp;
  let bid = Math.round(d.bid / mult);
  let ask = hasAsk ? Math.round((d.ask as number) / mult) : 0;
  const out: Tick[] = [];
  for (let i = 0; i < n; i++) {
    t += times[i];
    bid += bids[i];
    if (asks) ask += asks[i];
    const b = Number((bid * mult).toFixed(scale));
    const a = asks ? Number((ask * mult).toFixed(scale)) : Number((b + fallbackSpread).toFixed(scale));
    out.push({ time: t, bid: b, ask: Math.max(a, b) });
  }
  return out;
}

export function parseApiMinuteCandles(data: unknown): Bar[] {
  const d = data as Record<string, unknown> | null;
  const n = Array.isArray(d?.times) ? d.times.length : -1;
  if (!d || n < 0 || !num(d.timestamp)) throw invalid();
  if (n === 0) return [];
  if (!num(d.multiplier) || d.multiplier <= 0 || !num(d.shift) || d.shift <= 0 || ![d.open, d.high, d.low, d.close].every(num)) throw invalid();
  if (![d.times, d.opens, d.highs, d.lows, d.closes].every((c) => isNums(c, n))) throw invalid();
  const times = d.times as number[];
  const [opens, highs, lows, closes] = [d.opens, d.highs, d.lows, d.closes] as number[][];
  const volumes = Array.isArray(d.volumes) && d.volumes.length === n ? (d.volumes as number[]) : null;
  const mult = d.multiplier;
  const scale = decimalsOf(mult);
  const px = (units: number) => Number((units * mult).toFixed(scale));
  let t = d.timestamp;
  let o = Math.round((d.open as number) / mult);
  let h = Math.round((d.high as number) / mult);
  let l = Math.round((d.low as number) / mult);
  let c = Math.round((d.close as number) / mult);
  const out: Bar[] = [];
  for (let i = 0; i < n; i++) {
    t += times[i] * d.shift;
    o += opens[i];
    h += highs[i];
    l += lows[i];
    c += closes[i];
    if (volumes && volumes[i] === 0 && o === c && h === l && o === h) continue;
    const time = Math.floor(t / 60_000) * 60_000;
    const last = out[out.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, px(h));
      last.low = Math.min(last.low, px(l));
      last.close = px(c);
    } else {
      out.push({ time, open: px(o), high: px(h), low: px(l), close: px(c) });
    }
  }
  return out;
}

export function parseDatafeedMinutes(raw: Uint8Array, factor: number, dayStart: number): Bar[] {
  if (raw.length === 0) return [];
  const data = lzmaDecompress(raw);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let bad = 0;
  let n = 0;
  for (let off = 0; off + 24 <= data.length; off += 24, n++) {
    const o = view.getInt32(off + 4);
    const c = view.getInt32(off + 8);
    const l = view.getInt32(off + 12);
    const h = view.getInt32(off + 16);
    if (l > Math.min(o, c) || h < Math.max(o, c)) bad++;
  }
  const ohlc = n > 0 && bad / n > 0.3;
  const out: Bar[] = [];
  for (let off = 0; off + 24 <= data.length; off += 24) {
    const sec = view.getInt32(off);
    const o = view.getInt32(off + 4);
    const c = view.getInt32(off + (ohlc ? 16 : 8));
    const l = view.getInt32(off + 12);
    const h = view.getInt32(off + (ohlc ? 8 : 16));
    const vol = view.getFloat32(off + 20);
    if (vol === 0 && o === c && h === l && o === h) continue;
    if (sec < 0 || sec >= 86_400) continue;
    out.push({ time: dayStart + Math.floor(sec / 60) * 60_000, open: o / factor, high: h / factor, low: l / factor, close: c / factor });
  }
  return out;
}
