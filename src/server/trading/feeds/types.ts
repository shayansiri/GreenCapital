import type { Instrument } from "@/lib/trading/instruments";
import type { Bar, Timeframe } from "@/lib/trading/candles";
import type { Quote } from "@/lib/trading/math";
import { describeNetError, marketFetch } from "../net";

export type FeedId = "binance" | "streamdata" | "oanda" | "massive" | "alltick" | "dukascopy" | "simulated";

export type FeedStatus = { id: FeedId; connected: boolean; lastTickAt: number | null; error: string | null };

export interface Feed {
  readonly id: FeedId;
  readonly live: boolean;
  historyOnly?(inst: Instrument): boolean;
  cachedHistory?(inst: Instrument, tf: Timeframe, count: number): Promise<Bar[]>;
  supports(inst: Instrument): boolean;
  setSymbols(symbols: string[]): void;
  onQuote(listener: (q: Quote) => void): void;
  history?(inst: Instrument, tf: Timeframe, count: number): Promise<Bar[]>;
  hasHistory?(inst: Instrument, tf: Timeframe): boolean;
  lastCandle?(inst: Instrument, tf: Timeframe): Bar | null;
  onSymbolsChanged?(listener: () => void): void;
  readonly historyFallback?: boolean;
  readonly primary?: boolean;
  readonly yieldToPrimary?: boolean;
  status(): FeedStatus;
  stop(): void;
}

export class UpstreamError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

export const incompleteHistory = new WeakSet<object>();

export async function fetchWithTimeout(url: string, timeoutMs: number, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await marketFetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    throw new UpstreamError(describeNetError(url, e, timeoutMs));
  } finally {
    clearTimeout(timer);
  }
}

export function limiter(n: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => {
    if (active >= n) return;
    const run = queue.shift();
    if (run) {
      active++;
      run();
    }
  };
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() =>
        task()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          }),
      );
      next();
    });
}

export function parseCodeOverrides(spec: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of spec.split(",")) {
    const [symbol, code] = part.split("=").map((x) => x.trim());
    if (symbol && code) out[symbol.toUpperCase()] = code;
  }
  return out;
}
