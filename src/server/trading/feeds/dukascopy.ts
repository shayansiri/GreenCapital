import { access, mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { INSTRUMENTS, INSTRUMENT_MAP, type Instrument } from "@/lib/trading/instruments";
import { aggregate, type Bar, type Timeframe } from "@/lib/trading/candles";
import { marketOpen } from "@/lib/trading/hours";
import type { Quote } from "@/lib/trading/math";
import { tradingConfig as cfg } from "../config";
import { dukascopyCode, parseApiMinuteCandles, parseApiTicks, parseDatafeedMinutes } from "./dukascopy-format";
import { fetchWithTimeout, incompleteHistory, limiter, UpstreamError, type Feed, type FeedStatus } from "./types";

const copper = (i: Instrument) => i.id === "XCUUSD";
const DAY = 86_400_000;
const DAY_RETRIES = 2;
const DAY_RETRY_PAUSE_MS = 1_500;
const DAY_RETRY_BUDGET_MS = 60_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const HEADERS = { "User-Agent": "Mozilla/5.0 sabzineh-trader", Accept: "application/json" };

const HISTORY_DAYS: Record<Timeframe, number> = { "1m": 8, "5m": 8, "15m": 10, "30m": 15, "1h": 25, "4h": 60, "1D": 120 };

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function createDukascopyFeed(): Feed {
  const listeners: ((q: Quote) => void)[] = [];
  let symbols: Instrument[] = [];
  const lastTick = new Map<string, number>();
  const pollQueue = limiter(6);
  const historyQueue = limiter(cfg.marketProxy ? 3 : 6);
  const memo = new Map<string, Bar[]>();
  const inflight = new Map<string, Promise<Bar[]>>();
  let lastTickAt: number | null = null;
  let error: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  async function poll(inst: Instrument) {
    const code = dukascopyCode(inst.dukascopy!.name);
    const since = lastTick.get(inst.id);
    const from = since ? since + 1 : Date.now() - 120_000;
    const res = await fetchWithTimeout(`${cfg.dukascopyApiUrl}/ticks/${code}?from=${from}`, cfg.upstreamTimeoutMs, { headers: HEADERS });
    if (!res.ok) throw new UpstreamError(`Dukascopy ticks ${inst.id}: HTTP ${res.status}`, res.status);
    const ticks = parseApiTicks(await res.json(), inst.sim.spread);
    for (const t of ticks) {
      if (since && t.time <= since) continue;
      lastTick.set(inst.id, t.time);
      lastTickAt = Date.now();
      for (const l of listeners) l({ symbol: inst.id, bid: t.bid, ask: t.ask, time: t.time });
    }
  }

  async function loop() {
    if (stopped) return;
    const now = Date.now();
    const open = symbols.filter((s) => marketOpen(s, now));
    const results = await Promise.allSettled(open.map((s) => pollQueue(() => poll(s))));
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    error = failed ? String((failed.reason as Error)?.message ?? failed.reason) : null;
    if (!stopped) timer = setTimeout(loop, failed ? Math.max(cfg.dukascopyPollMs, 5000) : cfg.dukascopyPollMs);
  }

  function cacheFile(inst: Instrument, dayStart: number) {
    return path.join(/*turbopackIgnore: true*/ path.resolve(/*turbopackIgnore: true*/ cfg.marketDir), "dukascopy", inst.id, `${ymd(dayStart)}.json`);
  }

  const partial = new Map<string, { at: number; bars: Bar[] }>();
  const settledDay = (day: number) => day + DAY + 7_200_000 < Date.now();
  function remember(key: string, bars: Bar[]) {
    memo.set(key, bars);
    if (memo.size > 3000) memo.delete(memo.keys().next().value!);
    partial.delete(key);
  }

  async function local(inst: Instrument, start: number): Promise<Bar[] | undefined> {
    const key = `${inst.id}:${start}`;
    const saved = memo.get(key);
    if (saved) return saved;
    const file = cacheFile(inst, start);
    const read = async (name: string) => {
      try {
        const rows: Bar[] = JSON.parse(await readFile(/*turbopackIgnore: true*/ name, "utf8"));
        if (Array.isArray(rows) && rows.every((r, i) => r.time >= start && r.time < start + DAY &&
            (!i || r.time > rows[i-1].time) && [r.open,r.high,r.low,r.close].every(Number.isFinite))) return rows;
      } catch {   }
    };
    if (settledDay(start)) {
      const rows = await read(file);
      if (rows) { remember(key, rows); return rows; }
    }
    const hit = partial.get(key);
    if (hit) return hit.bars;
    const rows = await read(file + ".partial");
    if (rows && !partial.has(key)) partial.set(key, { at: 0, bars: rows });
    return rows;
  }

  async function save(file: string, rows: Bar[]) {
    const tmp = file + "." + process.pid + "." + crypto.randomUUID();
    try {
      await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
      await writeFile(/*turbopackIgnore: true*/ tmp, JSON.stringify(rows));
      await rename(/*turbopackIgnore: true*/ tmp, file);
      return true;
    } catch {
      await unlink(/*turbopackIgnore: true*/ tmp).catch(() => {});
      console.warn("[market] candle cache write failed");
      return false;
    }
  }

  async function dayMinutes(inst: Instrument, dayStart: number): Promise<Bar[]> {
    const key = `${inst.id}:${dayStart}`;
    const settled = settledDay(dayStart);
    const file = cacheFile(inst, dayStart);
    const prior = await local(inst, dayStart);
    if (memo.has(key)) return memo.get(key)!;
    const hit = partial.get(key);
    if (!settled && hit && Date.now() - hit.at < 60_000) return hit.bars;
    const from = prior?.at(-1)?.time ?? dayStart;
    const code = dukascopyCode(copper(inst) ? "COPPERCMDUSD" : inst.dukascopy!.name);
    const d = new Date(dayStart);
    const url = settled
      ? `${cfg.dukascopyApiUrl}/candles/minute/${code}/BID/${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`
      : `${cfg.dukascopyApiUrl}/candles/minute/${code}/BID?from=${from}`;
    let bars: Bar[] | null = null;
    try {
      const res = await historyQueue(() => fetchWithTimeout(url, cfg.upstreamTimeoutMs, { headers: HEADERS }));
      if (res.ok) bars = parseApiMinuteCandles(await res.json()).filter((b) => b.time >= dayStart && b.time < dayStart + DAY);
    } catch {
    }
    if (bars === null && settled && !copper(inst)) {
      const feedUrl = `${cfg.dukascopyUrl}/${inst.dukascopy!.name}/${d.getUTCFullYear()}/${pad(d.getUTCMonth())}/${pad(d.getUTCDate())}/BID_candles_min_1.bi5`;
      const res = await historyQueue(() => fetchWithTimeout(feedUrl, cfg.upstreamTimeoutMs * 2, { headers: HEADERS }));
      if (res.status === 404 && d.getUTCDay() === 6) bars = [];
      else if (!res.ok) throw new UpstreamError(`Dukascopy datafeed ${inst.id}: HTTP ${res.status}`, res.status);
      else bars = parseDatafeedMinutes(new Uint8Array(await res.arrayBuffer()), inst.dukascopy!.factor, dayStart);
    }
    if (bars === null) throw new UpstreamError(`Dukascopy: no minute bars for ${inst.id} ${ymd(dayStart)}`);
    if (settled && !bars.length && prior?.length) throw new UpstreamError("No final day data yet");
    if (prior?.length) {
      const merged = new Map(prior.map(b => [b.time, b]));
      for (const bar of bars) merged.set(bar.time, bar);
      bars = [...merged.values()].sort((a,b) => a.time - b.time);
    }
    if (settled) {
      remember(key, bars);
      if (await save(file, bars)) await unlink(/*turbopackIgnore: true*/ file + ".partial").catch(() => {});
    } else {
      partial.set(key, { at: Date.now(), bars });
      if (partial.size > 200) partial.delete(partial.keys().next().value!);
      if (bars.length) await save(file + ".partial", bars);
    }
    return bars;
  }

  let warmStarted = false;
  const naps = new Set<() => void>();
  const nap = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t);
        naps.delete(done);
        resolve();
      };
      const t = setTimeout(done, ms);
      t.unref?.();
      naps.add(done);
    });

  async function cached(inst: Instrument, dayStart: number): Promise<boolean> {
    try {
      await access(/*turbopackIgnore: true*/ cacheFile(inst, dayStart));
      return true;
    } catch {
      return false;
    }
  }

  async function warmPass(list: Instrument[], days: number): Promise<{ loaded: number; missing: number }> {
    const today = Math.floor(Date.now() / DAY) * DAY;
    const tasks: { inst: Instrument; dayStart: number }[] = [];
    for (const inst of list) {
      for (let i = 1; i <= days; i++) {
        const dayStart = today - i * DAY;
        if (dayStart + DAY + 2 * 3_600_000 >= Date.now()) continue;
        if (!(await cached(inst, dayStart))) tasks.push({ inst, dayStart });
      }
    }
    let next = 0;
    let loaded = 0;
    let missing = 0;
    let failedInARow = 0;
    const worker = async () => {
      while (!stopped) {
        const task = tasks[next++];
        if (!task) return;
        try {
          await dayShared(task.inst, task.dayStart);
          loaded++;
          failedInARow = 0;
          await nap(cfg.warmupPauseMs);
        } catch {
          missing++;
          if (++failedInARow >= 4) {
            failedInARow = 0;
            await nap(Math.min(60_000, cfg.warmupRetryMs));
          } else await nap(cfg.warmupPauseMs * 3);
        }
        if ((loaded + missing) % 200 === 0) console.log(`[market] history warm-up: ${loaded + missing} of ${tasks.length} days done`);
      }
    };
    if (tasks.length) console.log(`[market] history warm-up: ${tasks.length} days to load for ${list.length} symbols (${days} days back)`);
    await Promise.all([worker(), worker()]);
    return { loaded, missing };
  }

  async function warmUp() {
    if (warmStarted || !cfg.warmup) return;
    warmStarted = true;
    await nap(cfg.warmupDelayMs);
    if (stopped) return;
    const list = INSTRUMENTS.filter((i) => (i.dukascopy || copper(i)) && i.group !== "crypto");
    for (const days of [...new Set([cfg.warmupDays, Math.max(cfg.warmupDays, cfg.warmupDeepDays)])]) {
      for (let round = 0; round < 6 && !stopped; round++) {
        const { loaded, missing } = await warmPass(list, days);
        if (stopped) return;
        console.log(`[market] history warm-up (${days} days back): ${loaded} days loaded, ${missing} could not be${missing ? `; trying again in ${Math.round((cfg.warmupRetryMs * (round + 1)) / 60_000)} min` : ""}`);
        if (!missing) break;
        await nap(cfg.warmupRetryMs * (round + 1));
      }
    }
  }

  function dayShared(inst: Instrument, dayStart: number): Promise<Bar[]> {
    const key = `${inst.id}:${dayStart}`;
    let pending = inflight.get(key);
    if (!pending) {
      pending = dayMinutes(inst, dayStart).finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    return pending;
  }

  return {
    id: "dukascopy",
    live: true,
    historyOnly: copper,
    async cachedHistory(inst, tf, count) {
      const today = Math.floor(Date.now() / DAY) * DAY;
      const n = Math.min(10, HISTORY_DAYS[tf]);
      const rows = await Promise.all(Array.from({ length: n }, (_, i) => local(inst, today - (n-1-i)*DAY)));
      return aggregate(rows.flatMap(r => r ?? []), tf, inst.group).slice(-count);
    },
    supports: (inst) => Boolean(inst.dukascopy) && inst.group !== "crypto",
    setSymbols(list) {
      symbols = list.map((s) => INSTRUMENT_MAP[s]).filter((i): i is Instrument => Boolean(i?.dukascopy));
      if (!timer && !stopped && symbols.length) loop();
      if (symbols.length) void warmUp();
    },
    onQuote: (l) => void listeners.push(l),
    async history(inst, tf, count) {
      const today = Math.floor(Date.now() / DAY) * DAY;
      const days = HISTORY_DAYS[tf];
      const starts = Array.from({ length: days }, (_, i) => today - (days - 1 - i) * DAY);
      const giveUpAt = Date.now() + DAY_RETRY_BUDGET_MS;
      const missing: number[] = [];
      const perDay = await Promise.all(
        starts.map(async (s) => {
          for (let attempt = 0; ; attempt++) {
            try {
              return await dayShared(inst, s);
            } catch {
              const pause = DAY_RETRY_PAUSE_MS * (attempt + 1);
              if (attempt >= DAY_RETRIES || Date.now() + pause >= giveUpAt) {
                missing.push(s);
                return await local(inst, s) ?? [];
              }
              await sleep(pause);
            }
          }
        }),
      );
      const out = aggregate(perDay.flat(), tf, inst.group).slice(-count);
      if (missing.length) {
        missing.sort((a, b) => a - b);
        console.warn(`[market] ${inst.id} ${tf} Dukascopy history misses ${missing.length} of ${days} days (${missing.map(ymd).join(", ")}); asked for again at the next chart`);
        incompleteHistory.add(out);
      }
      return out;
    },
    status: (): FeedStatus => ({ id: "dukascopy", connected: lastTickAt !== null && Date.now() - lastTickAt < 5 * 60_000, lastTickAt, error }),
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      for (const wake of [...naps]) wake();
    },
  };
}

