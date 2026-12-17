import { INSTRUMENT_MAP, type Instrument } from "@/lib/trading/instruments";
import { TF_MS, bucketStart, type Bar } from "@/lib/trading/candles";
import type { Quote } from "@/lib/trading/math";
import type { Feed, FeedStatus } from "./types";

const DAY = 86_400_000;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

export function createSimulatedFeed(tickMs = 400): Feed {
  const listeners: ((q: Quote) => void)[] = [];
  const mids = new Map<string, number>();
  let symbols: Instrument[] = [];
  let lastTickAt: number | null = null;
  const random = rng(Date.now() & 0xffffffff);

  const midOf = (inst: Instrument) => mids.get(inst.id) ?? inst.sim.price;

  const timer = setInterval(() => {
    const now = Date.now();
    for (const inst of symbols) {
      if (random() < 0.35) continue;
      const sigma = inst.sim.vol * Math.sqrt(tickMs / DAY);
      const mid = midOf(inst) * Math.exp(gauss(random) * sigma);
      mids.set(inst.id, mid);
      const half = inst.sim.spread / 2;
      const bid = Number((mid - half).toFixed(inst.digits));
      const ask = Number((mid + half).toFixed(inst.digits));
      lastTickAt = now;
      for (const l of listeners) l({ symbol: inst.id, bid, ask: Math.max(ask, bid), time: now });
    }
  }, tickMs);

  return {
    id: "simulated",
    live: false,
    supports: () => true,
    setSymbols(list) {
      symbols = list.map((s) => INSTRUMENT_MAP[s]).filter((i): i is Instrument => Boolean(i));
    },
    onQuote: (l) => void listeners.push(l),
    async history(inst, tf, count) {
      const ms = TF_MS[tf];
      const now = Date.now();
      const lastStart = bucketStart(tf, now, inst.group);
      const r = rng(hash(`${inst.id}:${tf}:${lastStart}`));
      const sigma = inst.sim.vol * Math.sqrt(ms / DAY);
      const steps = Array.from({ length: count }, () => gauss(r) * sigma);
      const total = steps.reduce((a, b) => a + b, 0);
      let price = midOf(inst) / Math.exp(total);
      const bars: Bar[] = [];
      for (let i = 0; i < count; i++) {
        const open = price;
        const close = open * Math.exp(steps[i]);
        const wick = () => Math.abs(gauss(r)) * sigma * 0.4;
        const round = (v: number) => Number(v.toFixed(inst.digits));
        bars.push({
          time: lastStart - (count - 1 - i) * ms,
          open: round(open),
          high: round(Math.max(open, close) * (1 + wick())),
          low: round(Math.min(open, close) * (1 - wick())),
          close: round(close),
        });
        price = close;
      }
      return bars;
    },
    status: (): FeedStatus => ({ id: "simulated", connected: true, lastTickAt, error: null }),
    stop: () => clearInterval(timer),
  };
}
