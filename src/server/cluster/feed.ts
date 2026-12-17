import "server-only";
import type { Quote } from "@/lib/trading/math";
import type { Bar } from "@/lib/trading/candles";
import type { AccountSnapshot } from "@/server/trading/engine";
import { currentPlatform } from "@/server/trading";

type Platform = NonNullable<ReturnType<typeof currentPlatform>>;

export type FeedFrame =
  | { t: "hello"; conn: string; simulated: boolean; costs: Record<string, number>; quotes: Quote[]; bars: Record<string, Bar> }
  | { t: "q"; q: Quote[]; b: Record<string, Bar> }
  | { t: "a"; id: string; s: AccountSnapshot }
  | { t: "n"; id: string; level: "info" | "success" | "warn" | "error"; text: string }
  | { t: "c"; costs: Record<string, number> }
  | { t: "p" };

export type FeedInterest = { conn: string; accounts: string[]; high: string[]; low: string[] };

const QUOTES_MS = 25;
const ACCOUNTS_MS = 250;
const PING_MS = 2_000;
const UNWATCH_GRACE_MS = 3_000;
const MAX_QUEUED = 4_000;

type Conn = {
  id: string;
  send: (bytes: Uint8Array) => void;
  accounts: Map<string, () => void>;
  dirty: Set<string>;
  watchKey: string;
  unwatch: (() => void) | null;
  close: () => void;
};

const enc = new TextEncoder();
const frame = (f: FeedFrame) => enc.encode(JSON.stringify(f) + "\n");

class LeaderFeeds {
  private conns = new Map<string, Conn>();
  private platform: Platform | null = null;
  private pending = new Map<string, Quote>();
  private offQuote: (() => void) | null = null;
  private offCosts: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticks = 0;
  private flushing = false;

  open(p: Platform, signal: AbortSignal | null): Response {
    if (this.platform !== p) this.bind(p);
    const id = crypto.randomUUID();
    let conn!: Conn;
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        let closed = false;
        conn = {
          id,
          accounts: new Map(),
          dirty: new Set(),
          watchKey: "",
          unwatch: null,
          send: (bytes) => {
            if (closed) return;
            if ((controller.desiredSize ?? 0) < -MAX_QUEUED) return conn.close();
            try {
              controller.enqueue(bytes);
            } catch {
              conn.close();
            }
          },
          close: () => {
            if (closed) return;
            closed = true;
            this.conns.delete(id);
            for (const off of conn.accounts.values()) off();
            conn.accounts.clear();
            const unwatch = conn.unwatch;
            if (unwatch) setTimeout(unwatch, UNWATCH_GRACE_MS);
            try {
              controller.close();
            } catch {
            }
            if (this.conns.size === 0) this.stopTimer();
          },
        };
        this.conns.set(id, conn);
        const quotes: Quote[] = [];
        const bars: Record<string, Bar> = {};
        for (const q of p.hub.allQuotes()) {
          quotes.push(q);
          const b = p.hub.lastMinute(q.symbol);
          if (b) bars[q.symbol] = b;
        }
        conn.send(frame({ t: "hello", conn: id, simulated: p.hub.simulated, costs: p.settings.commissions(), quotes, bars }));
        this.startTimer();
      },
      cancel: () => conn?.close(),
    });
    signal?.addEventListener("abort", () => conn?.close());
    return new Response(body, {
      headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
    });
  }

  sync(want: FeedInterest): boolean {
    const conn = this.conns.get(want.conn);
    const p = this.platform;
    if (!conn || !p || currentPlatform() !== p) return false;
    const accounts = new Set(want.accounts);
    for (const [id, off] of conn.accounts) {
      if (accounts.has(id)) continue;
      off();
      conn.accounts.delete(id);
      conn.dirty.delete(id);
    }
    for (const id of accounts) {
      if (conn.accounts.has(id)) continue;
      conn.accounts.set(
        id,
        p.engine.subscribe(id, (e) => {
          if (e.type === "notice") conn.send(frame({ t: "n", id, level: e.level, text: e.text }));
          else conn.dirty.add(id);
        }),
      );
      conn.dirty.add(id);
    }
    const key = `${want.high.join(",")}|${want.low.join(",")}`;
    if (key !== conn.watchKey) {
      conn.watchKey = key;
      const before = conn.unwatch;
      conn.unwatch = p.hub.watch(want.high, want.low);
      if (before) setTimeout(before, UNWATCH_GRACE_MS);
    }
    return true;
  }

  private bind(p: Platform) {
    for (const c of [...this.conns.values()]) c.close();
    this.offQuote?.();
    this.offCosts?.();
    this.platform = p;
    this.pending.clear();
    this.offQuote = p.hub.onQuoteListener((q) => this.pending.set(q.symbol, q));
    this.offCosts = p.settings.onChange(() => this.broadcast(frame({ t: "c", costs: p.settings.commissions() })));
  }

  private broadcast(bytes: Uint8Array) {
    for (const c of this.conns.values()) c.send(bytes);
  }

  private startTimer() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), QUOTES_MS);
  }

  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private tick() {
    const p = this.platform;
    if (!p || currentPlatform() !== p) {
      for (const c of [...this.conns.values()]) c.close();
      return;
    }
    this.ticks++;
    if (this.pending.size) {
      const q = [...this.pending.values()];
      this.pending.clear();
      const b: Record<string, Bar> = {};
      for (const x of q) {
        const bar = p.hub.lastMinute(x.symbol);
        if (bar) b[x.symbol] = bar;
      }
      this.broadcast(frame({ t: "q", q, b }));
    }
    if (this.ticks % (ACCOUNTS_MS / QUOTES_MS) === 0) void this.flushAccounts(p);
    if (this.ticks % (PING_MS / QUOTES_MS) === 0) this.broadcast(frame({ t: "p" }));
  }

  private async flushAccounts(p: Platform) {
    if (this.flushing) return;
    this.flushing = true;
    try {
      const made = new Map<string, Uint8Array | null>();
      for (const conn of [...this.conns.values()]) {
        if (!conn.dirty.size) continue;
        const ids = [...conn.dirty];
        conn.dirty.clear();
        for (const id of ids) {
          if (!made.has(id)) {
            try {
              made.set(id, frame({ t: "a", id, s: await p.engine.snapshot(id) }));
            } catch {
              made.set(id, null);
            }
          }
          const bytes = made.get(id);
          if (bytes && conn.accounts.has(id)) conn.send(bytes);
        }
      }
    } finally {
      this.flushing = false;
    }
  }
}

const g = globalThis as unknown as { __gcLeaderFeeds?: LeaderFeeds };
export const leaderFeeds = (): LeaderFeeds => (g.__gcLeaderFeeds ??= new LeaderFeeds());
