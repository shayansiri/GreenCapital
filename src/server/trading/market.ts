import { LiveCandleStore } from "./live-candles";
import { LiveCandleArchive } from "./live-archive";
import { INSTRUMENTS, INSTRUMENT_MAP, conversionPairs, type Instrument } from "@/lib/trading/instruments";
import { TF_MS, TIMEFRAMES, aggregate, bucketStart, historyCount, mergeBar, type Bar, type Timeframe } from "@/lib/trading/candles";
import { marketOpen } from "@/lib/trading/hours";
import type { Quote } from "@/lib/trading/math";
import { tradingConfig } from "./config";
import { createBinanceFeed } from "./feeds/binance";
import { createDukascopyFeed } from "./feeds/dukascopy";
import { createMassiveFeed } from "./feeds/massive";
import { createAlltickFeed } from "./feeds/alltick";
import { createOandaFeed } from "./feeds/oanda";
import { createStreamdataFeed as createLegacyFeed } from "./feeds/streamdata-legacy";
import { createStreamdataFeed, type StreamdataFeed } from "./feeds/streamdata";
import { reachHint } from "./net";
import { createSimulatedFeed } from "./feeds/simulated";
import { incompleteHistory, type Feed, type FeedStatus } from "./feeds/types";

const KEEP_MINUTES = 3 * 1440;
const HISTORY_TTL_MS = 30_000;
const HISTORY_INCOMPLETE_MS = 20_000;
const HISTORY_WATCHED_TTL_MS = 30 * 60_000;
export const HISTORY_PATIENCE_MS = 3_000;
const HISTORY_SICK_MS = 10 * 60_000;
const PRIMARY_SICK_MS = 30_000;
const QUICK_WAIT_MS = 1_200;
export const FAILOVER_MS = 10_000;
const REBALANCE_MS = 5_000;

export type MarketHubOptions = { feed?: "live" | "simulated"; feeds?: Feed[] };

type WatchPriority = "high" | "low";

export class MarketHub {
  readonly simulated: boolean;
  private feeds: Feed[];
  private quotes = new Map<string, Quote>();
  private raw = new Map<string, Quote>();
  private askMarkup = new Map<string, number>();
  private minutes = new Map<string, Bar[]>();
  private recorder: LiveCandleStore | null = null;
  private archive: LiveCandleArchive | null = null;
  private archived = new Set<string>();
  private archiveTimers: ReturnType<typeof setTimeout>[] = [];
  private recordingStart: Promise<void> | null = null;
  private watchers = new Map<string, Record<WatchPriority, number>>();
  private listeners = new Set<(q: Quote) => void>();
  private historyCache = new Map<string, { at: number; bars: Promise<Bar[]> }>();
  private historyLoaded = new Map<string, { at: number; bars: Bar[] }>();
  private historySick = new Map<string, number>();
  private watchedSince = new Map<string, number>();
  private lastFrom = new Map<string, number>();
  private rebalanceTimer: ReturnType<typeof setInterval> | null = null;
  private assigned = new Map<Feed, string>();

  constructor(opts: MarketHubOptions = {}) {
    const mode = opts.feed ?? tradingConfig.feed;
    this.simulated = mode === "simulated";
    this.feeds =
      opts.feeds ??
      (this.simulated
        ? [createSimulatedFeed()]
        : [
            ...(tradingConfig.streamdataApiKey ? [createStreamdataFeed()] : []),
...(!tradingConfig.streamdataApiKey && tradingConfig.streamdataToken ? [createLegacyFeed()] : []),
            createBinanceFeed(),
            ...(tradingConfig.oandaToken ? [createOandaFeed()] : []),
            ...(tradingConfig.massiveApiKey ? [createMassiveFeed()] : []),
            ...(tradingConfig.alltickToken ? [createAlltickFeed()] : []),
            createDukascopyFeed(),
          ]);
    for (const f of this.feeds) {
      f.onQuote((q) => this.onQuote(q, f));
      f.onSymbolsChanged?.(() => this.refresh());
    }
  }

  startRecording(dir = tradingConfig.marketDir, opts: { all?: boolean; watchDelayMs?: number } = {}): Promise<void> {
    if (this.simulated) return Promise.resolve();
    if (this.recordingStart) return this.recordingStart;
    this.recordingStart = (async () => {
      const store = await LiveCandleStore.open(dir);
      const saved = await store.load();
      const current = this.minutes.get("XAUUSD") ?? [];
      for (const b of current) mergeBar(saved, b, "1m", "metal");
      this.minutes.set("XAUUSD", saved);
      this.recorder = store;
      for (const b of current) store.put(b);
      store.start();
      this.watch(["XAUUSD"]);
      console.log(`[market] continuous XAUUSD recording started; restored ${saved.length} candles`);
      if (opts.all ?? tradingConfig.recordAll) await this.startArchive(dir, opts.watchDelayMs ?? tradingConfig.recordWatchDelayMs);
    })();
    return this.recordingStart;
  }

  private async startArchive(dir: string, watchDelayMs: number) {
    try {
      const archive = await LiveCandleArchive.open(dir);
      const ids = INSTRUMENTS.filter((i) => i.group !== "crypto" && i.id !== "XAUUSD").map((i) => i.id);
      const kept = await archive.load(Date.now() - KEEP_MINUTES * 60_000);
      let restored = 0;
      for (const id of ids) {
        const inst = INSTRUMENT_MAP[id];
        const saved = kept.get(id) ?? [];
        const current = this.minutes.get(id) ?? [];
        for (const b of current) mergeBar(saved, b, "1m", inst.group);
        if (saved.length) this.minutes.set(id, saved);
        for (const b of current) archive.put(id, b);
        restored += saved.length;
        this.archived.add(id);
      }
      this.archive = archive;
      archive.start();
      const cutoff = () => archive.prune(Date.now() - tradingConfig.recordKeepDays * 86_400_000).catch(() => 0);
      void cutoff();
      const daily = setInterval(() => void cutoff(), 6 * 3_600_000);
      daily.unref?.();
      this.archiveTimers.push(daily as unknown as ReturnType<typeof setTimeout>);
      const begin = () => void this.watch([], ids);
      if (watchDelayMs > 0) {
        const t = setTimeout(begin, watchDelayMs);
        t.unref?.();
        this.archiveTimers.push(t);
      } else begin();
      console.log(`[market] continuous recording of ${ids.length} more symbols started; restored ${restored} candles`);
    } catch (e) {
      console.error("[market] recording of the other symbols could not start (gold still records):", (e as Error)?.message ?? e);
    }
  }

  async flushRecording(): Promise<void> {
    await Promise.all([this.recorder?.flush(), this.archive?.flush()]);
  }

  private feedsFor(inst: Instrument): Feed[] {
    const list = this.feeds.filter((f) => f.supports(inst));
    return list.some((f) => f.primary) ? list.filter((f) => !f.yieldToPrimary) : list;
  }

  feedFor(inst: Instrument): Feed | undefined {
    return this.feedsFor(inst)[0];
  }

  private coveredAbove(feed: Feed, inst: Instrument, now: number): boolean {
    const list = this.feedsFor(inst);
    return list.slice(0, list.indexOf(feed)).some((f) => now - (this.lastFrom.get(`${f.id}:${inst.id}`) ?? -Infinity) < FAILOVER_MS);
  }

  private onQuote(q: Quote, from?: Feed) {
    const inst = INSTRUMENT_MAP[q.symbol];
    if (from && inst) {
      const now = Date.now();
      if (!this.feedsFor(inst).includes(from)) return;
      if (this.coveredAbove(from, inst, now)) return;
      this.lastFrom.set(`${from.id}:${q.symbol}`, now);
    }
    const prev = this.raw.get(q.symbol);
    if (prev && q.time < prev.time) return;
    this.raw.set(q.symbol, q);
    if (inst) {
      const bars = this.minutes.get(q.symbol) ?? [];
      const minute = Math.floor(q.time / 60_000) * 60_000;
      mergeBar(bars, { time: minute, open: q.bid, high: q.bid, low: q.bid, close: q.bid }, "1m", inst.group);
      const keep = q.symbol === "XAUUSD" && this.recorder ? 43200 : KEEP_MINUTES;
      if (bars.length > keep + 200) bars.splice(0, bars.length - keep);
      if (q.symbol === "XAUUSD" && bars.length) this.recorder?.put(bars[bars.length - 1]);
      else if (this.archive && this.archived.has(q.symbol) && bars.length) this.archive.put(q.symbol, bars[bars.length - 1]);
      this.minutes.set(q.symbol, bars);
    }
    this.publish(q);
  }

  private publish(raw: Quote) {
    const add = this.askMarkup.get(raw.symbol);
    const inst = INSTRUMENT_MAP[raw.symbol];
    const q = add && inst ? { ...raw, ask: Math.max(raw.bid, Number((raw.ask + add).toFixed(inst.digits))) } : raw;
    this.quotes.set(q.symbol, q);
    for (const l of this.listeners) l(q);
  }

  setAskMarkup(symbol: string, pips: number) {
    const inst = INSTRUMENT_MAP[symbol];
    if (!inst) return;
    const add = pips * inst.pip;
    if ((this.askMarkup.get(symbol) ?? 0) === add) return;
    if (add) this.askMarkup.set(symbol, add);
    else this.askMarkup.delete(symbol);
    const raw = this.raw.get(symbol);
    if (raw) this.publish(raw);
  }

  push(q: Quote) {
    this.onQuote(q);
  }

  onQuoteListener(listener: (q: Quote) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  quote(symbol: string): Quote | undefined {
    return this.quotes.get(symbol);
  }

  readonly lookup = (symbol: string) => this.quotes.get(symbol);

  allQuotes(): Quote[] {
    return [...this.quotes.values()];
  }

  lastMinute(symbol: string): Bar | undefined {
    const bars = this.minutes.get(symbol);
    return bars?.[bars.length - 1];
  }

  watch(high: string[], low: string[] = []): () => void {
    const lists: [WatchPriority, string[]][] = [
      ["high", [...new Set(high.filter((s) => INSTRUMENT_MAP[s]))]],
      ["low", [...new Set(low.filter((s) => INSTRUMENT_MAP[s]))]],
    ];
    for (const [priority, list] of lists) {
      for (const s of list) {
        if (!this.watchers.has(s)) this.watchedSince.set(s, Date.now());
        const w = this.watchers.get(s) ?? { high: 0, low: 0 };
        w[priority]++;
        this.watchers.set(s, w);
      }
    }
    this.refresh();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      for (const [priority, list] of lists) {
        for (const s of list) {
          const w = this.watchers.get(s);
          if (!w) continue;
          w[priority] = Math.max(0, w[priority] - 1);
          if (w.high + w.low === 0) {
            this.watchers.delete(s);
            this.watchedSince.delete(s);
          }
        }
      }
      this.refresh();
    };
  }

  private wanted(): string[] {
    const out = new Set<string>();
    const add = (s: string) => {
      out.add(s);
      for (const pair of INSTRUMENT_MAP[s] ? conversionPairs(INSTRUMENT_MAP[s]) : []) out.add(pair);
    };
    for (const [s, w] of this.watchers) if (w.high > 0) add(s);
    for (const [s, w] of this.watchers) if (w.high === 0) add(s);
    return [...out];
  }

  private refresh() {
    const wanted = [...this.wanted()];
    const now = Date.now();
    for (const f of this.feeds) {
      const mine = wanted.filter((s) => {
        const inst = INSTRUMENT_MAP[s];
        return inst && this.feedsFor(inst).includes(f) && !this.coveredAbove(f, inst, now);
      });
      const key = mine.join(",");
      if (this.assigned.get(f) === key) continue;
      this.assigned.set(f, key);
      f.setSymbols(mine);
    }
    const fallbacks = wanted.some((s) => INSTRUMENT_MAP[s] && this.feedsFor(INSTRUMENT_MAP[s]).length > 1);
    if (fallbacks && !this.rebalanceTimer) {
      this.rebalanceTimer = setInterval(() => this.refresh(), REBALANCE_MS);
      this.rebalanceTimer.unref?.();
    } else if (!fallbacks && this.rebalanceTimer) {
      clearInterval(this.rebalanceTimer);
      this.rebalanceTimer = null;
    }
  }

  untradableReason(inst: Instrument, now = Date.now()): string | null {
    if (!this.simulated && !marketOpen(inst, now)) return "بازار این نماد بسته است.";
    const q = this.quotes.get(inst.id);
    if (!q) return "قیمت زنده این نماد هنوز دریافت نشده است.";
    const maxAge = inst.group === "crypto" ? tradingConfig.cryptoQuoteMaxAgeMs : tradingConfig.quoteMaxAgeMs;
    if (now - q.time > maxAge) return "قیمت زنده این نماد به‌روز نیست؛ کمی بعد دوباره امتحان کنید.";
    return null;
  }

  historyCount(_symbol: string, tf: Timeframe): number {
    return historyCount(tf);
  }

  async history(symbol: string, tf: Timeframe, count = 500): Promise<Bar[]> {
    const inst = INSTRUMENT_MAP[symbol];
    if (!inst) throw new Error(`Unknown symbol ${symbol}`);
    return this.withLive(inst, tf, count, await this.base(inst, tf, count));
  }

  private historyFeeds(inst: Instrument) {
    return [...new Set([...this.feedsFor(inst), ...this.feeds.filter(f => f.historyOnly?.(inst))])];
  }

  async historyQuick(symbol: string, tf: Timeframe, count = 500): Promise<{ bars: Bar[]; complete: boolean }> {
    const inst = INSTRUMENT_MAP[symbol];
    if (!inst) throw new Error(`Unknown symbol ${symbol}`);
    const full = this.base(inst, tf, count);
    const loaded = this.historyLoaded.get(`${symbol}:${tf}`);
    const preview = loaded && Date.now() - loaded.at < HISTORY_WATCHED_TTL_MS ? loaded.bars : this.preview(inst, tf) ?? [];
    const source = this.historyFeeds(inst).find(f => f.cachedHistory);
    const disk = preview.length >= 20 || !source?.cachedHistory ? Promise.resolve(preview)
      : source.cachedHistory(inst, tf, count).catch(() => preview);
    const ready = full.then(bars => ({ bars: this.withLive(inst, tf, count, bars), complete: true }));
    const first = await Promise.race([ready, disk.then(() => null)]);
    if (first) return first;
    const saved = await disk;
    const bars = this.withLive(inst, tf, count, saved.length > preview.length ? saved : preview);
    if (bars.length > 1) return { bars, complete: false };
    const quick = await Promise.race([ready, new Promise<null>((r) => setTimeout(() => r(null), QUICK_WAIT_MS))]);
    if (quick) return quick;
    const recent = this.recentCandles(symbol, tf, count);
    if (recent.length || bars.length) return { bars: recent.length ? recent : bars, complete: false };
    return ready;
  }

  private preview(inst: Instrument, tf: Timeframe): Bar[] | null {
    const shorter = TIMEFRAMES.filter((t) => TF_MS[t] < TF_MS[tf] && TF_MS[tf] % TF_MS[t] === 0).reverse();
    for (const t of shorter) {
      const loaded = this.historyLoaded.get(`${inst.id}:${t}`);
      if (!loaded || Date.now() - loaded.at > HISTORY_WATCHED_TTL_MS) continue;
      const bars = aggregate(loaded.bars, tf, inst.group);
      if (bars.length >= 20) return bars;
    }
    return null;
  }

  private base(inst: Instrument, tf: Timeframe, count: number): Promise<Bar[]> {
    const key = `${inst.id}:${tf}:${count}`;
    const hit = this.historyCache.get(key);
    if (hit && this.historyFresh(inst.id, hit.at)) return hit.bars;
    const at = Date.now();
    const bars = this.fetchHistory(inst, tf, count);
    this.historyCache.set(key, { at, bars });
    bars.then(
      (list) => {
        if (list.length) this.historyLoaded.set(`${inst.id}:${tf}`, { at, bars: list });
        if (incompleteHistory.has(list)) {
          const forget = setTimeout(() => {
            if (this.historyCache.get(key)?.bars === bars) this.historyCache.delete(key);
          }, HISTORY_INCOMPLETE_MS);
          forget.unref?.();
        }
      },
      () => this.historyCache.delete(key),
    );
    return bars;
  }

  recentCandles(symbol: string, tf: Timeframe, count: number): Bar[] {
    const inst = INSTRUMENT_MAP[symbol];
    return inst ? this.withLive(inst, tf, count, []) : [];
  }

  private liveSource(inst: Instrument): Feed | undefined {
    const now = Date.now();
    return this.feedsFor(inst).find((f) => now - (this.lastFrom.get(`${f.id}:${inst.id}`) ?? -Infinity) < FAILOVER_MS);
  }

  private withLive(inst: Instrument, tf: Timeframe, count: number, base: Bar[]): Bar[] {
    const out = base.map((b) => ({ ...b }));
    const live = this.minutes.get(inst.id) ?? [];
    const forming = this.liveSource(inst)?.lastCandle?.(inst, tf);
    if (forming && bucketStart(tf, forming.time, inst.group) === forming.time) {
      const from = out.at(-1)?.time ?? 0;
      for (const minute of live) {
        if (minute.time >= forming.time) break;
        if (minute.time >= from) mergeBar(out, minute, tf, inst.group);
      }
      let i = out.length - 1;
      while (i >= 0 && out[i].time > forming.time) i--;
      if (i >= 0 && out[i].time === forming.time) out[i] = { ...forming };
      else if (i === out.length - 1) out.push({ ...forming });
    }
    const from = out.length ? out[out.length - 1].time : 0;
    for (const b of live) if (b.time + TF_MS["1m"] > from) mergeBar(out, b, tf, inst.group);
    return out.slice(-count);
  }

  private historyFresh(symbol: string, at: number): boolean {
    const age = Date.now() - at;
    if (age < HISTORY_TTL_MS) return true;
    const since = this.watchedSince.get(symbol);
    return since !== undefined && since <= at + 60_000 && age < HISTORY_WATCHED_TTL_MS;
  }

  private fetchHistory(inst: Instrument, tf: Timeframe, count: number): Promise<Bar[]> {
    const now = Date.now();
    const sick = (f: Feed) => (this.historySick.get(f.id) ?? 0) > now;
    const rank = (f: Feed) => (sick(f) ? 4 : 0) + (f.primary ? 0 : 1) + (f.historyFallback ? 1 : 0);
    const sources = this.historyFeeds(inst)
      .filter((f) => f.history && (f.hasHistory?.(inst, tf) ?? true))
      .sort((a, b) => rank(a) - rank(b));
    if (sources.length === 0) return Promise.reject(new Error(`No history for ${inst.id}`));

    return new Promise<Bar[]>((resolve, reject) => {
      const started = Date.now();
      const notes: string[] = [];
      let next = 0;
      let running = 0;
      let done = false;
      let failure: unknown = null;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const finish = (bars: Bar[] | null, by?: Feed) => {
        done = true;
        if (timer) clearTimeout(timer);
        const took = Date.now() - started;
        if (notes.length || took > HISTORY_PATIENCE_MS) {
          const detail = notes.join("; ");
          console.warn(`[market] ${inst.id} ${tf} history${by ? ` from ${by.id} in ${(took / 1000).toFixed(1)} s` : " unavailable"}${detail ? ` (${detail})` : ""}${reachHint(detail)}`);
        }
        if (bars) resolve(bars);
        else if (failure) reject(failure);
        else resolve([]);
      };
      const ask = () => {
        if (done || next >= sources.length) return;
        const feed = sources[next++];
        const t0 = Date.now();
        running++;
        if (timer) clearTimeout(timer);
        timer = !feed.primary && next < sources.length && !sick(sources[next]) ? setTimeout(ask, HISTORY_PATIENCE_MS) : null;
        feed.history!(inst, tf, count).then(
          (bars) => {
            running--;
            if (bars.length) this.historySick.delete(feed.id);
            else {
              this.historySick.set(feed.id, Date.now() + (feed.primary ? PRIMARY_SICK_MS : HISTORY_SICK_MS));
              notes.push(`${feed.id}: no candles`);
            }
            if (done) return;
            if (bars.length) finish(bars, feed);
            else settleOrContinue();
          },
          (e: unknown) => {
            running--;
            this.historySick.set(feed.id, Date.now() + (feed.primary ? PRIMARY_SICK_MS : HISTORY_SICK_MS));
            notes.push(`${feed.id}: ${(e as Error)?.message ?? e} after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
            failure = e;
            if (!done) settleOrContinue();
          },
        );
      };
      const settleOrContinue = () => {
        if (next < sources.length) ask();
        else if (running === 0) finish(null);
      };
      ask();
    });
  }

  status(): FeedStatus[] {
    return this.feeds.map((f) => f.status());
  }

  streamdata(): StreamdataFeed | undefined {
    return this.feeds.find((f): f is StreamdataFeed => f.id === "streamdata" && "details" in f);
  }

  describe(): string {
    return this.feeds.map((f) => f.id).join(" + ");
  }

  stop() {
    if (this.rebalanceTimer) clearInterval(this.rebalanceTimer);
    for (const f of this.feeds) f.stop();
    for (const t of this.archiveTimers.splice(0)) {
      clearTimeout(t);
      clearInterval(t);
    }
    void this.recorder?.close().catch(() => console.error("[market] final candle save failed"));
    void this.archive?.close().catch(() => console.error("[market] final candle archive save failed"));
  }
}
