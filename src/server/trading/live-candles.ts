import { createClient, type Client } from "@libsql/client";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Bar } from "@/lib/trading/candles";

export class LiveCandleStore {
  private client: Client;
  private pending = new Map<number, Bar>();
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private constructor(url: string) { this.client = createClient({ url }); }

  static async open(dir: string): Promise<LiveCandleStore> {
    await mkdir(dir, { recursive: true });
    const store = new LiveCandleStore(pathToFileURL(join(resolve(dir), "live-xauusd.db")).href);
    try {
      await store.client.execute("PRAGMA journal_mode=WAL");
      await store.client.execute("PRAGMA synchronous=FULL");
      await store.client.execute(`CREATE TABLE IF NOT EXISTS candles (
        time INTEGER PRIMARY KEY, open REAL NOT NULL, high REAL NOT NULL,
        low REAL NOT NULL, close REAL NOT NULL)`);
      return store;
    } catch (e) { store.client.close(); throw e; }
  }

  async load(limit = 43200): Promise<Bar[]> {
    const result = await this.client.execute({
      sql: "SELECT time,open,high,low,close FROM candles ORDER BY time DESC LIMIT ?",
      args: [limit],
    });
    return result.rows.reverse().map(r => ({ time: Number(r.time), open: Number(r.open),
      high: Number(r.high), low: Number(r.low), close: Number(r.close) }));
  }

  put(bar: Bar) {
    if (this.closed || ![bar.time,bar.open,bar.high,bar.low,bar.close].every(Number.isFinite)
      || bar.time % 60000 !== 0 || bar.low <= 0 || bar.high < Math.max(bar.open,bar.close)
      || bar.low > Math.min(bar.open,bar.close)) return;
    this.pending.set(bar.time, { ...bar });
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flush().catch(() => console.error("[market] live candle save failed; retrying"));
    }, 5000);
    this.timer.unref?.();
  }

  async flush(): Promise<void> {
    if (this.running) await this.running;
    if (!this.pending.size) return;
    const batch = [...this.pending.values()];
    this.pending.clear();
    const work = this.client.batch(batch.map(b => ({
      sql: `INSERT INTO candles(time,open,high,low,close) VALUES(?,?,?,?,?)
        ON CONFLICT(time) DO UPDATE SET open=excluded.open, high=excluded.high,
        low=excluded.low, close=excluded.close`,
      args: [b.time,b.open,b.high,b.low,b.close],
    })), "write").then(() => undefined).catch(e => {
      for (const b of batch) if (!this.pending.has(b.time)) this.pending.set(b.time,b);
      throw e;
    });
    this.running = work;
    try { await work; } finally { if (this.running === work) this.running = null; }
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    await this.flush();
    this.client.close();
  }
}
