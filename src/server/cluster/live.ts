import "server-only";
import type { Quote } from "@/lib/trading/math";
import type { Bar } from "@/lib/trading/candles";
import type { AccountSnapshot } from "@/server/trading/engine";
import { currentPlatform, platform } from "@/server/trading";
import { clusterConfig, clusterEnabled } from "./config";
import { clusterNode } from "./node";
import { CLUSTER_HEADER, leaderCall } from "./forward";
import type { FeedFrame } from "./feed";

export type LiveEvent =
  | { type: "account"; snapshot?: AccountSnapshot }
  | { type: "notice"; level: "info" | "success" | "warn" | "error"; text: string };

export interface LiveSource {
  readonly simulated: boolean;
  ready(): Promise<void>;
  commissions(): Record<string, number>;
  onCosts(fn: () => void): () => void;
  quote(symbol: string): Quote | undefined;
  lastMinute(symbol: string): Bar | undefined;
  onQuote(fn: (q: Quote) => void): () => void;
  watch(high: string[], low: string[]): () => void;
  snapshot(accountId: string): Promise<AccountSnapshot>;
  subscribe(accountId: string, fn: (e: LiveEvent) => void): () => void;
  current(): boolean;
}

function localSource(p: NonNullable<ReturnType<typeof currentPlatform>>): LiveSource {
  return {
    simulated: p.hub.simulated,
    ready: () => p.ready,
    commissions: () => p.settings.commissions(),
    onCosts: (fn) => p.settings.onChange(fn),
    quote: (s) => p.hub.quote(s),
    lastMinute: (s) => p.hub.lastMinute(s),
    onQuote: (fn) => p.hub.onQuoteListener(fn),
    watch: (high, low) => p.hub.watch(high, low),
    snapshot: (id) => p.engine.snapshot(id),
    subscribe: (id, fn) => p.engine.subscribe(id, (e) => fn(e.type === "notice" ? { type: "notice", level: e.level, text: e.text } : { type: "account" })),
    current: () => currentPlatform() === p,
  };
}

export function liveSource(): LiveSource | null {
  if (clusterNode().isLeader()) {
    const p = clusterEnabled() ? currentPlatform() : platform();
    return p ? localSource(p) : null;
  }
  return leaderRelay();
}


const SILENT_MS = 8_000;
const READY_WAIT_MS = 15_000;
const SYNC_DELAY_MS = 20;

class LeaderRelay implements LiveSource {
  simulated = false;
  private quotes = new Map<string, Quote>();
  private bars = new Map<string, Bar>();
  private costs: Record<string, number> = {};
  private snaps = new Map<string, AccountSnapshot>();
  private accounts = new Map<string, Set<(e: LiveEvent) => void>>();
  private quoteFns = new Set<(q: Quote) => void>();
  private costFns = new Set<() => void>();
  private watchers = new Map<string, { high: number; low: number }>();
  private conn: string | null = null;
  private running = false;
  private abort: AbortController | null = null;
  private waiters = new Set<() => void>();
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private syncing = false;
  private syncAgain = false;

  ready(): Promise<void> {
    this.ensureRunning();
    if (this.conn) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(() => {
        this.waiters.delete(done);
        reject(new Error("[cluster] the leader's live feed is not reachable"));
      }, READY_WAIT_MS);
      this.waiters.add(done);
    });
  }

  commissions() {
    return this.costs;
  }
  onCosts(fn: () => void) {
    this.costFns.add(fn);
    return () => void this.costFns.delete(fn);
  }
  quote(symbol: string) {
    return this.quotes.get(symbol);
  }
  lastMinute(symbol: string) {
    return this.bars.get(symbol);
  }
  onQuote(fn: (q: Quote) => void) {
    this.quoteFns.add(fn);
    return () => void this.quoteFns.delete(fn);
  }
  current() {
    return !clusterNode().isLeader();
  }

  watch(high: string[], low: string[]): () => void {
    const lists: ["high" | "low", string[]][] = [
      ["high", [...new Set(high)]],
      ["low", [...new Set(low)]],
    ];
    for (const [k, list] of lists) {
      for (const s of list) {
        const w = this.watchers.get(s) ?? { high: 0, low: 0 };
        w[k]++;
        this.watchers.set(s, w);
      }
    }
    this.scheduleSync();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      for (const [k, list] of lists) {
        for (const s of list) {
          const w = this.watchers.get(s);
          if (!w) continue;
          w[k] = Math.max(0, w[k] - 1);
          if (w.high + w.low === 0) this.watchers.delete(s);
        }
      }
      this.scheduleSync();
    };
  }

  async snapshot(accountId: string): Promise<AccountSnapshot> {
    const known = this.snaps.get(accountId);
    if (known) return known;
    return (await leaderCall("terminalInit", { accountId })).initial;
  }

  subscribe(accountId: string, fn: (e: LiveEvent) => void): () => void {
    let set = this.accounts.get(accountId);
    if (!set) {
      set = new Set();
      this.accounts.set(accountId, set);
      this.scheduleSync();
    }
    set.add(fn);
    this.ensureRunning();
    return () => {
      set.delete(fn);
      if (set.size === 0 && this.accounts.get(accountId) === set) {
        this.accounts.delete(accountId);
        this.snaps.delete(accountId);
        this.scheduleSync();
      }
    };
  }


  private ensureRunning() {
    if (this.running || clusterNode().isLeader()) return;
    this.running = true;
    void this.run().finally(() => {
      this.running = false;
    });
  }

  private async run() {
    const node = clusterNode();
    let skipTerm: number | undefined;
    while (!node.isLeader()) {
      const target = await node.leaderToForward(clusterConfig().leaseMs + 6_000, skipTerm);
      if (target === "self") break;
      if (!target) continue;
      skipTerm = undefined;
      const ctl = new AbortController();
      this.abort = ctl;
      let last = performance.now();
      const watchdog = setInterval(() => {
        const leader = node.leader;
        if (node.isLeader() || (leader && leader.term !== target.term) || performance.now() - last > SILENT_MS) ctl.abort();
      }, 1_000);
      try {
        const res = await fetch(`${target.nodeUrl}/api/cluster/feed`, { headers: { [CLUSTER_HEADER]: clusterConfig().secret }, cache: "no-store", signal: ctl.signal });
        if (!res.ok || !res.body) {
          await res.body?.cancel().catch(() => {});
          skipTerm = target.term;
          throw new Error(`feed answered ${res.status}`);
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          last = performance.now();
          buf += dec.decode(value, { stream: true });
          let nl = buf.indexOf("\n");
          while (nl >= 0) {
            const line = buf.slice(0, nl);
            buf = buf.slice(nl + 1);
            if (line) this.onFrame(JSON.parse(line) as FeedFrame);
            nl = buf.indexOf("\n");
          }
        }
      } catch {
      } finally {
        clearInterval(watchdog);
        this.abort = null;
        this.conn = null;
      }
      if (!node.isLeader()) await new Promise((r) => setTimeout(r, 300));
    }
    this.conn = null;
    this.snaps.clear();
  }

  private onFrame(f: FeedFrame) {
    switch (f.t) {
      case "hello": {
        this.conn = f.conn;
        this.simulated = f.simulated;
        this.costs = f.costs;
        for (const q of f.quotes) this.quotes.set(q.symbol, q);
        for (const [s, b] of Object.entries(f.bars)) this.bars.set(s, b);
        for (const fn of this.costFns) fn();
        this.scheduleSync(0);
        for (const done of [...this.waiters]) done();
        break;
      }
      case "q": {
        for (const [s, b] of Object.entries(f.b)) this.bars.set(s, b);
        for (const q of f.q) {
          this.quotes.set(q.symbol, q);
          for (const fn of this.quoteFns) fn(q);
        }
        break;
      }
      case "a": {
        const listeners = this.accounts.get(f.id);
        if (!listeners) break;
        const before = this.snaps.get(f.id);
        if (before && before.rev >= f.s.rev) break;
        this.snaps.set(f.id, f.s);
        for (const fn of listeners) fn({ type: "account", snapshot: f.s });
        break;
      }
      case "n": {
        for (const fn of this.accounts.get(f.id) ?? []) fn({ type: "notice", level: f.level, text: f.text });
        break;
      }
      case "c": {
        this.costs = f.costs;
        for (const fn of this.costFns) fn();
        break;
      }
    }
  }


  private scheduleSync(delay = SYNC_DELAY_MS) {
    if (this.syncTimer) {
      if (delay > 0) return;
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.sync();
    }, delay);
  }

  private async sync() {
    if (this.syncing) {
      this.syncAgain = true;
      return;
    }
    const conn = this.conn;
    if (!conn) return;
    this.syncing = true;
    try {
      const high: string[] = [];
      const low: string[] = [];
      for (const [s, w] of this.watchers) (w.high ? high : low).push(s);
      const known = await leaderCall("liveSync", { conn, accounts: [...this.accounts.keys()], high: high.sort(), low: low.sort() });
      if (!known && this.conn === conn) this.abort?.abort();
    } catch {
    } finally {
      this.syncing = false;
      if (this.syncAgain) {
        this.syncAgain = false;
        this.scheduleSync();
      }
    }
  }
}

const g = globalThis as unknown as { __gcLeaderRelay?: LeaderRelay };
const leaderRelay = (): LeaderRelay => (g.__gcLeaderRelay ??= new LeaderRelay());
