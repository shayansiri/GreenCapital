import { createClient, type Client } from "@libsql/client";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Bar } from "@/lib/trading/candles";

export class LiveCandleArchive {
  private client: Client;
  private pending = new Map<string, { symbol: string; bar: Bar }>();
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private constructor(url: string) {
    this.client = createClient({ url });
  }

  static async open(dir: string): Promise<LiveCandleArchive> {
    await mkdir(dir, { recursive: true });
    const store = new LiveCandleArchive(pathToFileURL(join(resolve(dir), "live-candles.db")).href);
    try {
      await store.client.execute("PRAGMA journal_mode=WAL");
      await store.client.execute("PRAGMA synchronous=NORMAL");
      await store.client.execute(`CREATE TABLE IF NOT EXISTS candles (
        symbol TEXT NOT NULL, time INTEGER NOT NULL, open REAL NOT NULL, high REAL NOT NULL,
        low REAL NOT NULL, close REAL NOT NULL, PRIMARY KEY (symbol, time)) WITHOUT ROWID`);
      return store;
    } catch (e) {
      store.client.close();
      throw e;
    }
  }

  async load(sinceMs: number): Promise<Map<string, Bar[]>> {
    const result = await this.client.execute({
      sql: "SELECT symbol,time,open,high,low,close FROM candles WHERE time >= ? ORDER BY symbol, time",
      args: [sinceMs],
    });
    const out = new Map<string, Bar[]>();
    for (const r of result.rows) {
      const list = out.get(String(r.symbol)) ?? [];
      list.push({ time: Number(r.time), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close) });
      out.set(String(r.symbol), list);
    }
    return out;
  }

  put(symbol: string, bar: Bar) {
    if (
      this.closed ||
      ![bar.time, bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) ||
      bar.time % 60000 !== 0 ||
      bar.low <= 0 ||
      bar.high < Math.max(bar.open, bar.close) ||
      bar.low > Math.min(bar.open, bar.close)
    )
      return;
    this.pending.set(`${symbol}|${bar.time}`, { symbol, bar: { ...bar } });
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flush().catch(() => console.error("[market] candle archive save failed; retrying"));
    }, 5000);
    this.timer.unref?.();
  }

  async flush(): Promise<void> {
    if (this.running) await this.running;
    if (!this.pending.size) return;
    const batch = [...this.pending.entries()];
    this.pending.clear();
    const work = this.client
      .batch(
        batch.map(([, { symbol, bar: b }]) => ({
          sql: `INSERT INTO candles(symbol,time,open,high,low,close) VALUES(?,?,?,?,?,?)
            ON CONFLICT(symbol,time) DO UPDATE SET open=excluded.open, high=excluded.high,
            low=excluded.low, close=excluded.close`,
          args: [symbol, b.time, b.open, b.high, b.low, b.close],
        })),
        "write",
      )
      .then(() => undefined)
      .catch((e) => {
        for (const [key, v] of batch) if (!this.pending.has(key)) this.pending.set(key, v);
        throw e;
      });
    this.running = work;
    try {
      await work;
    } finally {
      if (this.running === work) this.running = null;
    }
  }

  async prune(beforeMs: number): Promise<number> {
    const r = await this.client.execute({ sql: "DELETE FROM candles WHERE time < ?", args: [beforeMs] });
    return r.rowsAffected;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    try {
      await this.flush();
    } finally {
      this.client.close();
    }
  }
}
