import { createHash } from "node:crypto";
import { and, asc, between, eq, inArray, or, sql } from "drizzle-orm";
import { db as defaultDb } from "@/server/db";
import {
  balanceAdjustments,
  newsEvents,
  orders,
  plans,
  positions,
  tournamentEntries,
  tournaments,
  tradeOrders,
  tradingAccounts,
  type AccountStatus,
  type CloseReason,
  type Phase,
} from "@/server/db/schema";
import { INSTRUMENT_MAP, conversionPairs, type Instrument } from "@/lib/trading/instruments";
import {
  breachOf,
  checkPendingPrice,
  checkStops,
  checkTrail,
  checkVolume,
  closePriceOf,
  commissionUsd,
  dayKeyOf,
  lossFloors,
  marginUsd,
  openPriceOf,
  parseLeverage,
  pendingSide,
  pendingTriggered,
  profitUsd,
  roundLots,
  roundToTick,
  stopHit,
  toCents,
  checkTpLevels,
  isShortTrade,
  profitCapCents,
  tpReached,
  trailedStop,
  type PendingType,
  type Quote,
  type Side,
  type TpLevel,
} from "@/lib/trading/math";
import { DomainError } from "@/lib/errors";
import { faDateTime, faNum, money } from "@/lib/format";
import { SHORT_TRADE_SECONDS } from "@/config/business";
import { limitPct, parseRiskPhases, planRiskLimits, riskPctText, type FloatingRiskAction, type PlanRiskLimits } from "@/lib/risk-rules";
import { activeNewsFor, NEWS_WINDOW_MS, newsBlockText, newsClock, newsName, newsWindow, type NewsItem } from "@/lib/news";
import { PHASE_LABEL } from "@/lib/labels";
import { logActivity } from "@/server/services/activity";
import { expireIdleTargetRounds, passTargetRound } from "@/server/services/target";
import { isTargetPhase, targetPrizeCents, targetRoundEndsAt, TARGET_ROUND_DAYS } from "@/lib/target";
import type { RulesSnapshot } from "@/lib/rules";
import { tradingConfig } from "./config";
import type { MarketHub } from "./market";

type DB = typeof defaultDb;

export type EngineRules = {
  maxDailyLoss: number;
  maxTotalLoss: number;
  target: number | null;
  minTradingDays: number;
  leverage: number;
};

export type LivePosition = {
  id: string;
  symbol: string;
  side: Side;
  volume: number;
  openPrice: number;
  openTime: number;
  sl: number | null;
  tp: number | null;
  commissionPerLot: number;
  trailPips: number | null;
  tpLevels: TpLevel[];
  worstCents: number | null;
};

export type TournamentWindow = { name: string; startsAt: number; endsAt: number };

const encodeLevels = (levels: TpLevel[]) => (levels.length ? JSON.stringify(levels) : null);
function decodeLevels(text: string | null): TpLevel[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text) as unknown;
    return Array.isArray(list) ? list.filter((l): l is TpLevel => Number.isFinite(l?.price) && Number.isFinite(l?.volume)) : [];
  } catch {
    return [];
  }
}

export type Pricing = { commissionPerLot(symbol: string): number };
const defaultPricing: Pricing = { commissionPerLot: (symbol) => INSTRUMENT_MAP[symbol]?.commissionPerLot ?? 0 };

export type TradeClient = { ip: string | null; userAgent: string | null; deviceId?: string | null; fingerprint?: string | null; hardwareId?: string | null };

export type LiveOrder = {
  id: string;
  symbol: string;
  type: PendingType;
  volume: number;
  price: number;
  sl: number | null;
  tp: number | null;
  createdAt: number;
  client?: TradeClient | null;
};

type LiveAccount = {
  id: string;
  userId: string;
  risk: PlanRiskLimits;
  newsRule: boolean;
  login: string | null;
  phase: Phase;
  status: AccountStatus;
  statusNote: string | null;
  startCents: number;
  balanceCents: number;
  dayStartCents: number;
  dayKey: string;
  rules: EngineRules;
  targetReachedAt: number | null;
  roundEndsAt: number | null;
  tradingDays: Set<string>;
  positions: Map<string, LivePosition>;
  orders: Map<string, LiveOrder>;
  writes: Promise<void>;
  pendingWrites: number;
  lastEquityWrite: number;
  trailed: Set<string>;
  capDay: string | null;
  failedWrites: number;
  used: Set<string>;
  tournament: TournamentWindow | null;
  ddBp: number;
  dailyDdBp: number;
  peakCents: number;
  trailBp: number;
  ddDirty: boolean;
};

export type EngineEvent =
  | { type: "account"; accountId: string }
  | { type: "notice"; accountId: string; level: "info" | "success" | "warn" | "error"; text: string };

export type PositionView = LivePosition & { currentPrice: number | null; profitCents: number | null; commissionCents: number };

export type AccountSnapshot = {
  id: string;
  login: string | null;
  phase: Phase;
  status: AccountStatus;
  statusNote: string | null;
  startCents: number;
  balanceCents: number;
  equityCents: number | null;
  marginCents: number;
  freeMarginCents: number | null;
  dayStartCents: number;
  floors: { daily: number; total: number };
  profitCapCents: number | null;
  profitCapPct: number | null;
  capReachedToday: boolean;
  floatingRisk: { pct: number; limitCents: number; action: FloatingRiskAction } | null;
  rules: EngineRules;
  targetReachedAt: number | null;
  roundEndsAt: number | null;
  news: NewsItem[] | null;
  tradingDays: number;
  positions: PositionView[];
  orders: LiveOrder[];
  rev: number;
  tournament: (TournamentWindow & { maxDrawdownPct: number; maxDailyDrawdownPct: number; maxTrailingDrawdownPct: number }) | null;
};

export type EngineOptions = {
  revBase?: number;
  fence?: (tx: DB) => Promise<void>;
  onFenced?: () => void;
  quoteWaitMs?: number;
};

export function requestScopedId(accountId: string, requestId: string, what: string): string {
  const h = createHash("sha256").update(`${accountId}\n${what}\n${requestId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const CONVERTED_BY = new Map<string, string[]>();
for (const inst of Object.values(INSTRUMENT_MAP)) {
  for (const pair of conversionPairs(inst)) {
    if (pair === inst.id) continue;
    CONVERTED_BY.set(pair, [...(CONVERTED_BY.get(pair) ?? []), inst.id]);
  }
}
const hasPositionIn = (acc: { positions: Map<string, { symbol: string }> }, symbol: string) => {
  for (const p of acc.positions.values()) if (p.symbol === symbol) return true;
  return false;
};

const EQUITY_WRITE_MS = Number(process.env.GC_EQUITY_WRITE_MS) > 0 ? Number(process.env.GC_EQUITY_WRITE_MS) : 10_000;
const EQUITY_FLUSH_MS = 1000;
type EquityUpdate = { equity: number; at: Date; dd: Record<string, number>; worst: { id: string; worstCents: number | null }[] };
const RISK_COLUMNS = {
  profitCapEnabled: plans.profitCapEnabled,
  profitCapPct: plans.profitCapPct,
  profitCapPhases: plans.profitCapPhases,
  floatingRiskEnabled: plans.floatingRiskEnabled,
  floatingRiskPct: plans.floatingRiskPct,
  floatingRiskPhases: plans.floatingRiskPhases,
  floatingRiskAction: plans.floatingRiskAction,
  newsPhases: plans.newsPhases,
};
const SYNC_MS = 3000;
const NEWS_SYNC_MS = 15_000;
const NEWS_AHEAD_MS = 8 * 86_400_000;
const NEWS_SHOWN_MS = 86_400_000;
const EXPIRY_SWEEP_MS = 60_000;

const CLOSE_LABEL: Record<CloseReason, string> = {
  manual: "بسته شد",
  sl: "با حد ضرر بسته شد",
  tp: "با حد سود بسته شد",
  breach: "به‌دلیل عبور از حد ضرر چالش بسته شد",
  admin: "توسط پشتیبانی بسته شد",
  profit_cap: "با رسیدن به سقف سود روزانه بسته شد",
  floating_risk: "با رسیدن به حد ریسک شناور بسته شد",
  demo_refill: "با تمام شدن موجودی حساب دمو بسته شد",
  tournament_end: "با پایان تورنومنت بسته شد",
  target: "با رسیدن به هدف چالش بسته شد",
  expired: "با پایان مهلت مرحله بسته شد",
  news: "پیش از خبر مهم بسته شد",
};

export class TradingEngine {
  private accounts = new Map<string, LiveAccount>();
  private loading = new Map<string, Promise<LiveAccount>>();
  private bySymbol = new Map<string, Set<string>>();
  private watching = new Map<string, () => void>();
  private listeners = new Map<string, Set<(e: EngineEvent) => void>>();
  private removed = new Set<string>();
  private offQuote: (() => void) | null = null;
  private syncTimer: ReturnType<typeof setInterval> | null = null;
  private rev: number;
  private lastSweep = 0;
  private news: NewsItem[] = [];
  private newsReadAt = -Infinity;

  constructor(
    readonly hub: MarketHub,
    private db: DB = defaultDb,
    private now: () => number = () => Date.now(),
    private pricing: Pricing = defaultPricing,
    private opts: EngineOptions = {},
  ) {
    this.rev = opts.revBase ?? Date.now() * 1000;
  }

  async start() {
    const busy = await this.db
      .select({ id: tradingAccounts.id })
      .from(tradingAccounts)
      .where(
        or(
          inArray(tradingAccounts.id, this.db.select({ id: positions.accountId }).from(positions).where(eq(positions.status, "open"))),
          inArray(tradingAccounts.id, this.db.select({ id: tradeOrders.accountId }).from(tradeOrders).where(eq(tradeOrders.status, "pending"))),
        ),
      );
    await Promise.all([...busy.map((a) => this.ensureAccount(a.id)), this.readNews()]);
    this.offQuote = this.hub.onQuoteListener((q) => this.onQuote(q));
    this.syncTimer = setInterval(() => void this.sync().catch((e) => console.error("[engine] sync failed", e)), SYNC_MS);
  }

  stop() {
    if (this.equityTimer) clearTimeout(this.equityTimer);
    this.equityTimer = null;
    this.offQuote?.();
    if (this.syncTimer) clearInterval(this.syncTimer);
    for (const off of this.watching.values()) off();
    this.watching.clear();
  }

  async flush() {
    for (const acc of this.accounts.values()) this.saveTrailed(acc);
    await Promise.all([...this.accounts.values()].map((a) => a.writes));
    await this.flushEquity();
    await Promise.all([...this.accounts.values()].map((a) => a.writes));
  }

  private equityQueue = new Map<string, EquityUpdate>();
  private equityTimer: ReturnType<typeof setTimeout> | null = null;
  private equityFlushing: Promise<void> | null = null;

  private queueEquity(accountId: string, u: EquityUpdate) {
    const old = this.equityQueue.get(accountId);
    if (old) {
      u.dd = { ...old.dd, ...u.dd };
      const merged = new Map(old.worst.map((w) => [w.id, w]));
      for (const w of u.worst) merged.set(w.id, w);
      u.worst = [...merged.values()];
    }
    this.equityQueue.set(accountId, u);
    if (!this.equityTimer) {
      this.equityTimer = setTimeout(() => {
        this.equityTimer = null;
        void this.flushEquity();
      }, EQUITY_FLUSH_MS);
      this.equityTimer.unref?.();
    }
  }

  private async flushEquity(): Promise<void> {
    if (this.equityFlushing) await this.equityFlushing;
    if (!this.equityQueue.size) return;
    const batch = this.equityQueue;
    this.equityQueue = new Map();
    const run = this.runWrite(async (db) => {
      for (const [id, u] of batch) {
        await db.update(tradingAccounts).set({ equityCents: u.equity, equityUpdatedAt: u.at, ...u.dd }).where(eq(tradingAccounts.id, id));
        for (const w of u.worst) await db.update(positions).set({ worstCents: w.worstCents }).where(eq(positions.id, w.id));
      }
    })
      .catch((e) => {
        if ((e as Error)?.name === "FencedError") {
          console.warn("[engine] equity write refused: this server is no longer the leader");
          this.opts.onFenced?.();
          return;
        }
        console.error("[engine] equity write failed", e);
        for (const [id, u] of batch) if (!this.equityQueue.has(id)) this.equityQueue.set(id, u);
      })
      .finally(() => {
        this.equityFlushing = null;
      });
    this.equityFlushing = run;
    await run;
  }


  subscribe(accountId: string, listener: (e: EngineEvent) => void): () => void {
    const set = this.listeners.get(accountId) ?? new Set();
    set.add(listener);
    this.listeners.set(accountId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(accountId);
    };
  }

  private emit(e: EngineEvent) {
    for (const l of this.listeners.get(e.accountId) ?? []) l(e);
  }

  private notice(acc: LiveAccount, level: "info" | "success" | "warn" | "error", text: string) {
    this.emit({ type: "notice", accountId: acc.id, level, text });
  }

  private changed(acc: LiveAccount) {
    this.emit({ type: "account", accountId: acc.id });
  }


  ensureAccount(id: string): Promise<LiveAccount> {
    if (this.removed.has(id)) return Promise.reject(new DomainError("این حساب معاملاتی حذف شده است."));
    const hit = this.accounts.get(id);
    if (hit) return Promise.resolve(hit);
    const inflight = this.loading.get(id);
    if (inflight) return inflight;
    const p = this.load(id).finally(() => this.loading.delete(id));
    this.loading.set(id, p);
    return p;
  }

  private async load(id: string): Promise<LiveAccount> {
    const [row] = await this.db
      .select({ a: tradingAccounts, rules: orders.rulesSnapshot, risk: RISK_COLUMNS })
      .from(tradingAccounts)
      .innerJoin(orders, eq(orders.id, tradingAccounts.orderId))
      .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
      .where(eq(tradingAccounts.id, id))
      .limit(1);
    if (!row) throw new DomainError("حساب معاملاتی پیدا نشد.");
    const a = row.a;
    const r = JSON.parse(row.rules) as RulesSnapshot;
    const [open, pending, history, window] = await Promise.all([
      this.db.select().from(positions).where(and(eq(positions.accountId, id), eq(positions.status, "open"))),
      this.db.select().from(tradeOrders).where(and(eq(tradeOrders.accountId, id), eq(tradeOrders.status, "pending"))),
      this.db.select({ openTime: positions.openTime }).from(positions).where(eq(positions.accountId, id)),
      a.phase === "tournament" ? this.tournamentWindows([id]).then((m) => m.get(id) ?? null) : Promise.resolve(null),
    ]);
    const startCents = a.startingBalance * 100;
    const balanceCents = a.balanceCents ?? startCents;
    const today = this.dayKey();
    const acc: LiveAccount = {
      id,
      userId: a.userId,
      risk: planRiskLimits(row.risk),
      newsRule: this.newsRuleOf(row.risk.newsPhases, a.phase),
      login: a.login,
      phase: a.phase,
      status: a.status,
      statusNote: a.statusNote,
      startCents,
      balanceCents,
      dayStartCents: a.dayKey === today && a.dayStartBalanceCents != null ? a.dayStartBalanceCents : balanceCents,
      dayKey: today,
      rules: {
        maxDailyLoss: r.maxDailyLoss,
        maxTotalLoss: r.maxTotalLoss,
        target: a.phase === "phase1" || a.phase === "target1" ? r.phase1Target : a.phase === "phase2" || a.phase === "target2" ? r.phase2Target : null,
        minTradingDays: r.minTradingDays,
        leverage: parseLeverage(r.leverage),
      },
      targetReachedAt: a.targetReachedAt ? +a.targetReachedAt : null,
      roundEndsAt: isTargetPhase(a.phase) && a.credentialsAssignedAt ? targetRoundEndsAt(a.credentialsAssignedAt) : null,
      tradingDays: new Set(history.map((h) => this.dayKey(+h.openTime))),
      positions: new Map(open.map((p) => [p.id, this.rowToLive(p)])),
      orders: new Map(
        pending.map((o) => [
          o.id,
          {
            id: o.id,
            symbol: o.symbol,
            type: o.type,
            volume: o.volume,
            price: o.price,
            sl: o.sl,
            tp: o.tp,
            createdAt: +o.createdAt,
            client: { ip: o.placedIp, userAgent: o.placedUserAgent, deviceId: o.placedDeviceId, fingerprint: o.placedFingerprint, hardwareId: o.placedHardwareId },
          },
        ]),
      ),
      writes: Promise.resolve(),
      pendingWrites: 0,
      lastEquityWrite: 0,
      trailed: new Set(),
      capDay: a.profitCapDay ?? null,
      failedWrites: 0,
      used: new Set(),
      tournament: window,
      ddBp: a.maxDrawdownBp ?? 0,
      dailyDdBp: a.maxDailyDrawdownBp ?? 0,
      peakCents: a.peakEquityCents ?? Math.max(startCents, balanceCents),
      trailBp: a.maxTrailingDrawdownBp ?? a.maxDrawdownBp ?? 0,
      ddDirty: false,
    };
    this.accounts.set(id, acc);
    for (const p of acc.positions.values()) this.index(acc, p.symbol);
    for (const o of acc.orders.values()) this.index(acc, o.symbol);
    if (a.dayKey !== today || a.dayStartBalanceCents == null) {
      this.write(acc, async (db) => {
        await db.update(tradingAccounts).set({ dayKey: acc.dayKey, dayStartBalanceCents: acc.dayStartCents }).where(eq(tradingAccounts.id, id));
      });
    }
    return acc;
  }

  private async tournamentWindows(ids: string[]): Promise<Map<string, TournamentWindow>> {
    if (!ids.length) return new Map();
    const rows = await this.db
      .select({ accountId: tradingAccounts.id, name: tournaments.name, startsAt: tournaments.startsAt, endsAt: tournaments.endsAt })
      .from(tradingAccounts)
      .innerJoin(tournamentEntries, eq(tournamentEntries.orderId, tradingAccounts.orderId))
      .innerJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
      .where(inArray(tradingAccounts.id, ids));
    return new Map(rows.map((r) => [r.accountId, { name: r.name, startsAt: +r.startsAt, endsAt: +r.endsAt }]));
  }


  private dayMemo = { minute: NaN, key: "" };

  private dayKey(t = this.now()) {
    const minute = Math.floor(t / 60_000);
    if (minute !== this.dayMemo.minute) this.dayMemo = { minute, key: dayKeyOf(t, tradingConfig.tradingDayTimeZone) };
    return this.dayMemo.key;
  }

  private write(acc: LiveAccount, fn: (db: DB) => Promise<void>) {
    acc.pendingWrites++;
    acc.writes = acc.writes
      .then(() => this.runWrite(fn))
      .catch((e) => {
        acc.failedWrites++;
        if ((e as Error)?.name === "FencedError") {
          console.warn(`[engine] write refused for account ${acc.id}: this server is no longer the leader`);
          this.opts.onFenced?.();
        } else console.error(`[engine] write failed for account ${acc.id}`, e);
      })
      .finally(() => {
        acc.pendingWrites--;
      });
  }

  private runWrite(fn: (db: DB) => Promise<void>): Promise<void> {
    const fence = this.opts.fence;
    if (!fence) return fn(this.db);
    return this.db.transaction(async (tx) => {
      const t = tx as unknown as DB;
      await fence(t);
      await fn(t);
    });
  }

  private async settled(acc: LiveAccount) {
    const failed = acc.failedWrites;
    await acc.writes;
    if (acc.failedWrites > failed) throw new DomainError("ثبت معامله در پایگاه داده انجام نشد؛ چند لحظه بعد دوباره امتحان کنید.");
  }

  private rowToLive(p: typeof positions.$inferSelect): LivePosition {
    return {
      id: p.id,
      symbol: p.symbol,
      side: p.side,
      volume: p.volume,
      openPrice: p.openPrice,
      openTime: +p.openTime,
      sl: p.sl,
      tp: p.tp,
      commissionPerLot: p.commissionPerLot ?? this.pricing.commissionPerLot(p.symbol),
      trailPips: p.trailPips,
      tpLevels: decodeLevels(p.tpLevels),
      worstCents: p.worstCents,
    };
  }

  private async replayedPosition(acc: LiveAccount, id: string): Promise<LivePosition | null> {
    if (acc.used.has(id)) await acc.writes;
    const live = acc.positions.get(id);
    if (live) return live;
    const [row] = await this.db.select().from(positions).where(and(eq(positions.id, id), eq(positions.accountId, acc.id))).limit(1);
    return row ? this.rowToLive(row) : null;
  }

  private async replayedOrder(acc: LiveAccount, id: string): Promise<Omit<LiveOrder, "client"> | null> {
    if (acc.used.has(id)) await acc.writes;
    const live = acc.orders.get(id);
    if (live) {
      const { client: _c, ...shown } = live;
      return shown;
    }
    const [o] = await this.db.select().from(tradeOrders).where(and(eq(tradeOrders.id, id), eq(tradeOrders.accountId, acc.id))).limit(1);
    return o ? { id: o.id, symbol: o.symbol, type: o.type, volume: o.volume, price: o.price, sl: o.sl, tp: o.tp, createdAt: +o.createdAt } : null;
  }

  private async replayedClose(acc: LiveAccount, partId: string, positionId: string) {
    if (acc.used.has(partId)) await acc.writes;
    const asResult = (r: typeof positions.$inferSelect) => ({
      id: r.id,
      profitCents: r.profitCents ?? 0,
      voidedProfitCents: r.voidedProfitCents ?? 0,
      commissionCents: r.commissionCents,
      price: r.closePrice ?? 0,
      volume: r.volume,
    });
    const [part] = await this.db.select().from(positions).where(and(eq(positions.id, partId), eq(positions.accountId, acc.id))).limit(1);
    if (part) return asResult(part);
    if (acc.positions.has(positionId)) return null;
    const [whole] = await this.db
      .select()
      .from(positions)
      .where(and(eq(positions.id, positionId), eq(positions.accountId, acc.id), eq(positions.status, "closed")))
      .limit(1);
    return whole ? asResult(whole) : null;
  }

  private index(acc: LiveAccount, symbol: string) {
    const set = this.bySymbol.get(symbol) ?? new Set();
    set.add(acc.id);
    this.bySymbol.set(symbol, set);
    if (!this.watching.has(symbol)) this.watching.set(symbol, this.hub.watch([symbol]));
  }

  private unindex(acc: LiveAccount, symbol: string) {
    const stillUsed = [...acc.positions.values()].some((p) => p.symbol === symbol) || [...acc.orders.values()].some((o) => o.symbol === symbol);
    if (stillUsed) return;
    const set = this.bySymbol.get(symbol);
    set?.delete(acc.id);
    if (set && set.size === 0) {
      this.bySymbol.delete(symbol);
      this.watching.get(symbol)?.();
      this.watching.delete(symbol);
    }
  }

  private inst(symbol: string): Instrument {
    const inst = INSTRUMENT_MAP[symbol];
    if (!inst) throw new DomainError("نماد معتبر نیست.");
    return inst;
  }

  private tradableInst(symbol: string): Instrument {
    const inst = this.inst(symbol);
    if (inst.retired) throw new DomainError(`نماد ${symbol} دیگر قابل معامله نیست؛ فقط می‌توانید معاملات باز آن را ببندید.`);
    return inst;
  }

  private positionProfit(p: LivePosition): { profitCents: number; commissionCents: number; price: number } | null {
    const q = this.hub.quote(p.symbol);
    if (!q) return null;
    const inst = INSTRUMENT_MAP[p.symbol];
    const price = closePriceOf(p.side, q);
    const usd = profitUsd(inst, p.side, p.volume, p.openPrice, price, this.hub.lookup);
    if (usd === null) return null;
    return { profitCents: toCents(usd), commissionCents: toCents(commissionUsd(p.commissionPerLot, p.volume)), price };
  }

  private equityCents(acc: LiveAccount): number | null {
    let eq = acc.balanceCents;
    for (const p of acc.positions.values()) {
      const pr = this.positionProfit(p);
      if (!pr) return null;
      eq += pr.profitCents - pr.commissionCents;
    }
    return eq;
  }

  private marginCents(acc: LiveAccount, extra?: { inst: Instrument; volume: number; price: number }): number | null {
    let total = 0;
    const items = [...acc.positions.values()].map((p) => ({ inst: INSTRUMENT_MAP[p.symbol], volume: p.volume, price: p.openPrice }));
    if (extra) items.push(extra);
    for (const it of items) {
      const usd = marginUsd(it.inst, it.volume, it.price, acc.rules.leverage, this.hub.lookup);
      if (usd === null) return null;
      total += toCents(usd);
    }
    return total;
  }

  private assertTradable(acc: LiveAccount) {
    if (acc.status !== "active") {
      throw new DomainError(acc.status === "failed" ? "این حساب ناموفق شده است و امکان معامله ندارد." : "این حساب فعال نیست و امکان معامله ندارد.");
    }
    if (acc.roundEndsAt !== null && this.now() >= acc.roundEndsAt) {
      this.expire(acc);
      throw new DomainError(`مهلت ${faNum(TARGET_ROUND_DAYS)} روزه این مرحله تمام شده است و امکان معامله ندارد.`);
    }
    if (acc.tournament) {
      const now = this.now();
      if (now < acc.tournament.startsAt) throw new DomainError(`تورنومنت هنوز شروع نشده است؛ معامله از ${faDateTime(acc.tournament.startsAt)} ممکن است.`);
      if (now >= acc.tournament.endsAt) throw new DomainError("تورنومنت به پایان رسیده است و معامله در این حساب ممکن نیست.");
    }
    const capPct = this.capPct(acc);
    if (capPct !== null && acc.capDay && acc.capDay === this.dayKey()) {
      throw new DomainError(`امروز به سقف سود روزانه (${riskPctText(capPct)}) رسیده‌اید؛ معامله از شروع روز معاملاتی بعد (نیمه‌شب به وقت تهران) دوباره ممکن است.`);
    }
  }

  private assertNoNews(acc: LiveAccount, symbol: string) {
    if (!acc.newsRule) return;
    const e = activeNewsFor(this.news, symbol, this.now());
    if (e) throw new DomainError(newsBlockText(e, symbol));
  }

  private async firstQuote(symbol: string) {
    if (!INSTRUMENT_MAP[symbol] || this.hub.quote(symbol)) return;
    const unwatch = this.hub.watch([symbol]);
    try {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          off();
          resolve();
        };
        const timer = setTimeout(done, this.opts.quoteWaitMs ?? 4_000);
        const off = this.hub.onQuoteListener((q) => {
          if (q.symbol === symbol) done();
        });
      });
    } finally {
      unwatch();
    }
  }

  private liveQuote(inst: Instrument): Quote {
    const reason = this.hub.untradableReason(inst, this.now());
    if (reason) throw new DomainError(reason);
    return this.hub.quote(inst.id)!;
  }


  async snapshot(accountId: string): Promise<AccountSnapshot> {
    const acc = await this.ensureAccount(accountId);
    return this.view(acc);
  }

  private view(acc: LiveAccount): AccountSnapshot {
    const equity = this.equityCents(acc);
    const margin = this.marginCents(acc) ?? 0;
    return {
      id: acc.id,
      login: acc.login,
      phase: acc.phase,
      status: acc.status,
      statusNote: acc.statusNote,
      startCents: acc.startCents,
      balanceCents: acc.balanceCents,
      equityCents: equity,
      marginCents: margin,
      freeMarginCents: equity === null ? null : equity - margin,
      dayStartCents: acc.dayStartCents,
      floors: lossFloors(acc.startCents, acc.dayStartCents, acc.rules),
      profitCapCents: this.capCents(acc),
      profitCapPct: this.capPct(acc),
      capReachedToday: acc.capDay === this.dayKey() && this.capPct(acc) !== null,
      floatingRisk: this.floatingRule(acc),
      rules: acc.rules,
      targetReachedAt: acc.targetReachedAt,
      roundEndsAt: acc.roundEndsAt,
      news: acc.newsRule ? this.news.filter((e) => e.at + NEWS_WINDOW_MS > this.now() && e.at - this.now() <= NEWS_SHOWN_MS) : null,
      tradingDays: acc.tradingDays.size,
      rev: ++this.rev,
      tournament: acc.tournament
        ? { ...acc.tournament, maxDrawdownPct: acc.ddBp / 100, maxDailyDrawdownPct: acc.dailyDdBp / 100, maxTrailingDrawdownPct: acc.trailBp / 100 }
        : null,
      positions: [...acc.positions.values()]
        .sort((a, b) => a.openTime - b.openTime)
        .map((p) => {
          const pr = this.positionProfit(p);
          return {
            ...p,
            currentPrice: pr?.price ?? null,
            profitCents: pr?.profitCents ?? null,
            commissionCents: pr?.commissionCents ?? toCents(commissionUsd(p.commissionPerLot, p.volume)),
          };
        }),
      orders: [...acc.orders.values()].sort((a, b) => a.createdAt - b.createdAt).map(({ client: _client, ...o }) => o),
    };
  }


  async placeMarket(
    accountId: string,
    input: { symbol: string; side: Side; volume: number; sl?: number | null; tp?: number | null },
    client: TradeClient | null = null,
    requestId: string | null = null,
  ) {
    const acc = await this.ensureAccount(accountId);
    await this.firstQuote(input.symbol);
    const id = requestId ? requestScopedId(acc.id, requestId, "open") : null;
    if (id) {
      const again = (await this.replayedPosition(acc, id)) ?? (acc.used.has(id) ? await this.replayedPosition(acc, id) : null);
      if (again) return again;
    }
    this.assertTradable(acc);
    const inst = this.tradableInst(input.symbol);
    this.assertNoNews(acc, inst.id);
    const vol = checkVolume(inst, input.volume);
    if ("error" in vol) throw new DomainError(vol.error);
    const q = this.liveQuote(inst);
    const sl = input.sl == null ? null : roundToTick(inst, input.sl);
    const tp = input.tp == null ? null : roundToTick(inst, input.tp);
    const stopError = checkStops(input.side, closePriceOf(input.side, q), sl, tp);
    if (stopError) throw new DomainError(stopError);
    const price = openPriceOf(input.side, q);
    this.assertMargin(acc, inst, vol.volume, price);
    const pos = this.openPosition(acc, { symbol: inst.id, side: input.side, volume: vol.volume, openPrice: price, sl, tp }, null, client, id);
    if (id) acc.used.add(id);
    await this.settled(acc);
    return pos;
  }

  private assertMargin(acc: LiveAccount, inst: Instrument, volume: number, price: number) {
    const equity = this.equityCents(acc);
    const margin = this.marginCents(acc, { inst, volume, price });
    if (equity === null || margin === null) throw new DomainError("قیمت تبدیل ارز هنوز دریافت نشده است؛ چند ثانیه بعد دوباره امتحان کنید.");
    if (margin > equity) throw new DomainError(`مارجین آزاد کافی نیست. مارجین لازم برای کل پوزیشن‌ها: ${money(margin)}`);
  }

  private openPosition(
    acc: LiveAccount,
    p: Omit<LivePosition, "id" | "openTime" | "commissionPerLot" | "trailPips" | "tpLevels" | "worstCents">,
    fromOrderId: string | null,
    client: TradeClient | null | undefined,
    id: string | null = null,
  ): LivePosition {
    const pos: LivePosition = {
      ...p,
      id: id ?? crypto.randomUUID(),
      openTime: this.now(),
      commissionPerLot: this.pricing.commissionPerLot(p.symbol),
      trailPips: null,
      tpLevels: [],
      worstCents: acc.phase === "tournament" ? 0 : null,
    };
    acc.positions.set(pos.id, pos);
    acc.tradingDays.add(this.dayKey(pos.openTime));
    this.index(acc, pos.symbol);
    this.write(acc, async (db) => {
      await db
        .insert(positions)
        .values({
          ...pos,
          tpLevels: null,
          accountId: acc.id,
          openTime: new Date(pos.openTime),
          fromOrderId,
          openIp: client?.ip ?? null,
          openUserAgent: client?.userAgent ?? null,
          openDeviceId: client?.deviceId ?? null,
          openFingerprint: client?.fingerprint ?? null,
          openHardwareId: client?.hardwareId ?? null,
        });
    });
    this.changed(acc);
    return pos;
  }

  async placePending(
    accountId: string,
    input: { symbol: string; type: PendingType; volume: number; price: number; sl?: number | null; tp?: number | null },
    client: TradeClient | null = null,
    requestId: string | null = null,
  ) {
    const acc = await this.ensureAccount(accountId);
    await this.firstQuote(input.symbol);
    const id = requestId ? requestScopedId(acc.id, requestId, "order") : null;
    if (id) {
      const again = (await this.replayedOrder(acc, id)) ?? (acc.used.has(id) ? await this.replayedOrder(acc, id) : null);
      if (again) return again;
    }
    this.assertTradable(acc);
    const inst = this.tradableInst(input.symbol);
    this.assertNoNews(acc, inst.id);
    const vol = checkVolume(inst, input.volume);
    if ("error" in vol) throw new DomainError(vol.error);
    const q = this.liveQuote(inst);
    const price = roundToTick(inst, input.price);
    const priceError = checkPendingPrice(input.type, price, q);
    if (priceError) throw new DomainError(priceError);
    const sl = input.sl == null ? null : roundToTick(inst, input.sl);
    const tp = input.tp == null ? null : roundToTick(inst, input.tp);
    const stopError = checkStops(pendingSide(input.type), price, sl, tp);
    if (stopError) throw new DomainError(stopError);
    const order: LiveOrder = { id: id ?? crypto.randomUUID(), symbol: inst.id, type: input.type, volume: vol.volume, price, sl, tp, createdAt: this.now(), client };
    acc.orders.set(order.id, order);
    this.index(acc, order.symbol);
    this.write(acc, async (db) => {
      const { client: _client, ...row } = order;
      await db.insert(tradeOrders).values({
        ...row,
        accountId: acc.id,
        createdAt: new Date(order.createdAt),
        placedIp: client?.ip ?? null,
        placedUserAgent: client?.userAgent ?? null,
        placedDeviceId: client?.deviceId ?? null,
        placedFingerprint: client?.fingerprint ?? null,
        placedHardwareId: client?.hardwareId ?? null,
      });
    });
    if (id) acc.used.add(id);
    this.changed(acc);
    await this.settled(acc);
    const { client: _c, ...shown } = order;
    return shown;
  }

  async modifyPosition(
    accountId: string,
    positionId: string,
    input: { sl: number | null; tp: number | null; trailPips?: number | null; tpLevels?: TpLevel[] | null },
  ) {
    const acc = await this.ensureAccount(accountId);
    const target = acc.positions.get(positionId);
    if (target) await this.firstQuote(target.symbol);
    this.assertTradable(acc);
    const pos = acc.positions.get(positionId);
    if (!pos) throw new DomainError("پوزیشن پیدا نشد.");
    const inst = this.inst(pos.symbol);
    const q = this.liveQuote(inst);
    let sl = input.sl == null ? null : roundToTick(inst, input.sl);
    const tp = input.tp == null ? null : roundToTick(inst, input.tp);
    const stopError = checkStops(pos.side, closePriceOf(pos.side, q), sl, tp);
    if (stopError) throw new DomainError(stopError);
    let trailPips = pos.trailPips;
    if (input.trailPips !== undefined) {
      if (input.trailPips === null) trailPips = null;
      else {
        const t = checkTrail(inst, input.trailPips);
        if ("error" in t) throw new DomainError(t.error);
        trailPips = t.pips;
      }
    }
    let tpLevels = pos.tpLevels;
    if (input.tpLevels !== undefined) {
      const l = checkTpLevels(inst, pos.side, closePriceOf(pos.side, q), pos.volume, input.tpLevels ?? [], tp);
      if ("error" in l) throw new DomainError(l.error);
      tpLevels = l.levels;
    } else {
      const last = tpLevels.at(-1);
      if (tp !== null && last && (pos.side === "buy" ? tp <= last.price : tp >= last.price)) {
        throw new DomainError("حد سود نهایی باید از همه مراحل حد سود دورتر باشد.");
      }
    }
    if (trailPips !== null) sl = trailedStop(inst, pos.side, sl, trailPips, q) ?? sl;
    pos.sl = sl;
    pos.tp = tp;
    pos.trailPips = trailPips;
    pos.tpLevels = tpLevels;
    acc.trailed.delete(pos.id);
    const levelsText = encodeLevels(tpLevels);
    this.write(acc, async (db) => {
      await db.update(positions).set({ sl, tp, trailPips, tpLevels: levelsText }).where(eq(positions.id, pos.id));
    });
    this.changed(acc);
    await this.settled(acc);
    return pos;
  }

  async modifyOrder(accountId: string, orderId: string, input: { price: number; sl: number | null; tp: number | null }) {
    const acc = await this.ensureAccount(accountId);
    const target = acc.orders.get(orderId);
    if (target) await this.firstQuote(target.symbol);
    this.assertTradable(acc);
    const order = acc.orders.get(orderId);
    if (!order) throw new DomainError("سفارش پیدا نشد.");
    const inst = this.inst(order.symbol);
    const q = this.liveQuote(inst);
    const price = roundToTick(inst, input.price);
    const priceError = checkPendingPrice(order.type, price, q);
    if (priceError) throw new DomainError(priceError);
    const sl = input.sl == null ? null : roundToTick(inst, input.sl);
    const tp = input.tp == null ? null : roundToTick(inst, input.tp);
    const stopError = checkStops(pendingSide(order.type), price, sl, tp);
    if (stopError) throw new DomainError(stopError);
    Object.assign(order, { price, sl, tp });
    this.write(acc, async (db) => {
      await db.update(tradeOrders).set({ price, sl, tp }).where(eq(tradeOrders.id, order.id));
    });
    this.changed(acc);
    await this.settled(acc);
    return order;
  }

  async closePosition(accountId: string, positionId: string, volume?: number, client: TradeClient | null = null, requestId: string | null = null) {
    const acc = await this.ensureAccount(accountId);
    const toClose = acc.positions.get(positionId);
    if (toClose) await this.firstQuote(toClose.symbol);
    const partId = requestId ? requestScopedId(acc.id, requestId, `close:${positionId}`) : null;
    if (partId) {
      const again = (await this.replayedClose(acc, partId, positionId)) ?? (acc.used.has(partId) ? await this.replayedClose(acc, partId, positionId) : null);
      if (again) return again;
    }
    this.assertTradable(acc);
    const pos = acc.positions.get(positionId);
    if (!pos) throw new DomainError("پوزیشن پیدا نشد یا قبلاً بسته شده است.");
    const inst = this.inst(pos.symbol);
    const q = this.liveQuote(inst);
    let vol = pos.volume;
    if (volume !== undefined) {
      const v = checkVolume(inst, volume);
      if ("error" in v) throw new DomainError(v.error);
      if (v.volume > pos.volume + inst.lotStep / 2) throw new DomainError("حجم بستن بیشتر از حجم پوزیشن است.");
      vol = v.volume;
    }
    const result = this.close(acc, pos, closePriceOf(pos.side, q), "manual", vol, false, client, partId);
    if (!result) throw new DomainError("قیمت تبدیل ارز هنوز دریافت نشده است؛ چند ثانیه بعد دوباره امتحان کنید.");
    if (partId) acc.used.add(partId);
    this.afterClose(acc);
    await this.settled(acc);
    return result;
  }

  async cancelOrder(accountId: string, orderId: string, requestId: string | null = null) {
    const acc = await this.ensureAccount(accountId);
    const order = acc.orders.get(orderId);
    if (!order) {
      if (requestId) {
        const [row] = await this.db.select({ status: tradeOrders.status }).from(tradeOrders).where(and(eq(tradeOrders.id, orderId), eq(tradeOrders.accountId, acc.id))).limit(1);
        if (row?.status === "cancelled") return;
      }
      throw new DomainError("سفارش پیدا نشد یا قبلاً اجرا شده است.");
    }
    this.dropOrder(acc, order, "cancelled", "لغو توسط معامله‌گر");
    this.changed(acc);
    await this.settled(acc);
  }

  async closeAllAsAdmin(accountId: string, note: string): Promise<number> {
    const acc = await this.ensureAccount(accountId);
    for (const pos of [...acc.positions.values()]) {
      const q = this.hub.quote(pos.symbol);
      if (q) this.close(acc, pos, closePriceOf(pos.side, q), "admin", pos.volume);
    }
    for (const order of [...acc.orders.values()]) this.dropOrder(acc, order, "cancelled", note);
    this.afterClose(acc);
    this.notice(acc, "warn", `${note}؛ معاملات باز این حساب بسته شد.`);
    this.changed(acc);
    await acc.writes;
    return acc.positions.size;
  }

  async release(accountIds: string[]) {
    for (const id of accountIds) {
      this.removed.add(id);
      const acc = this.accounts.get(id) ?? (await this.loading.get(id)?.catch(() => null));
      if (!acc) continue;
      const symbols = new Set([...acc.positions.values()].map((p) => p.symbol).concat([...acc.orders.values()].map((o) => o.symbol)));
      acc.positions.clear();
      acc.orders.clear();
      for (const s of symbols) this.unindex(acc, s);
      await acc.writes;
      this.accounts.delete(id);
      this.notice(acc, "error", "این حساب معاملاتی توسط پشتیبانی حذف شد.");
    }
  }

  async closeAll(accountId: string, client: TradeClient | null = null) {
    const acc = await this.ensureAccount(accountId);
    for (const symbol of new Set([...acc.positions.values()].map((p) => p.symbol))) await this.firstQuote(symbol);
    this.assertTradable(acc);
    for (const pos of [...acc.positions.values()]) {
      const inst = this.inst(pos.symbol);
      const q = this.liveQuote(inst);
      this.close(acc, pos, closePriceOf(pos.side, q), "manual", pos.volume, false, client);
    }
    this.afterClose(acc);
    await this.settled(acc);
  }


  private close(
    acc: LiveAccount,
    pos: LivePosition,
    price: number,
    reason: CloseReason,
    volume: number,
    level = false,
    client: TradeClient | null = null,
    partId: string | null = null,
  ) {
    const inst = INSTRUMENT_MAP[pos.symbol];
    const vol = Math.min(volume, pos.volume);
    const usd = profitUsd(inst, pos.side, vol, pos.openPrice, price, this.hub.lookup);
    if (usd === null) return null;
    if (level) pos.tpLevels = pos.tpLevels.slice(1);
    const levelsText = encodeLevels(pos.tpLevels);
    const closeTime = this.now();
    const priceProfitCents = toCents(usd);
    const voidedCents = priceProfitCents > 0 && reason !== "admin" && reason !== "news" && isShortTrade(acc.phase, pos.openTime, closeTime) ? priceProfitCents : 0;
    const profitCents = priceProfitCents - voidedCents;
    const commissionCents = toCents(commissionUsd(pos.commissionPerLot, vol));
    const remaining = roundLots(pos.volume - vol, inst.lotStep);
    const partial = remaining >= inst.minLot;
    const closedId = partial ? (partId ?? crypto.randomUUID()) : pos.id;
    if (partial) pos.volume = remaining;
    else {
      acc.positions.delete(pos.id);
      this.unindex(acc, pos.symbol);
    }
    const delta = profitCents - commissionCents;
    acc.balanceCents += delta;
    if (!partial) acc.trailed.delete(pos.id);
    let worstCents: number | null = null;
    if (pos.worstCents !== null) {
      const total = pos.volume + (partial ? vol : 0);
      worstCents = Math.min(profitCents, 0, Math.round((pos.worstCents * vol) / total));
      if (partial) pos.worstCents = Math.round((pos.worstCents * pos.volume) / total);
    }
    const closed = {
      status: "closed" as const,
      sl: pos.sl,
      closePrice: price,
      closeTime: new Date(closeTime),
      closeReason: reason,
      profitCents,
      voidedProfitCents: voidedCents > 0 ? voidedCents : null,
      commissionCents,
      ...(worstCents !== null ? { worstCents } : {}),
      ...(client
        ? { closeIp: client.ip, closeUserAgent: client.userAgent, closeDeviceId: client.deviceId ?? null, closeFingerprint: client.fingerprint ?? null }
        : {}),
    };
    this.write(acc, async (db) => {
      await db.transaction(async (tx) => {
        if (partial) {
          await tx.insert(positions).values({
            id: closedId,
            accountId: acc.id,
            symbol: pos.symbol,
            side: pos.side,
            volume: vol,
            openPrice: pos.openPrice,
            openTime: new Date(pos.openTime),
            tp: pos.tp,
            commissionPerLot: pos.commissionPerLot,
            trailPips: pos.trailPips,
            ...closed,
          });
          await tx.run(
            sql`update ${positions} set (open_ip, open_user_agent, open_device_id, open_fingerprint, open_hardware_id) = (select open_ip, open_user_agent, open_device_id, open_fingerprint, open_hardware_id from ${positions} where id = ${pos.id}) where id = ${closedId}`,
          );
          await tx
            .update(positions)
            .set({ volume: remaining, tpLevels: levelsText, ...(pos.worstCents !== null ? { worstCents: pos.worstCents } : {}) })
            .where(eq(positions.id, pos.id));
        } else {
          await tx.update(positions).set(closed).where(eq(positions.id, pos.id));
        }
        await tx
          .update(tradingAccounts)
          .set({ balanceCents: sql`coalesce(${tradingAccounts.balanceCents}, ${acc.startCents}) + ${delta}` })
          .where(eq(tradingAccounts.id, acc.id));
      });
    });
    if (reason !== "manual" && reason !== "profit_cap") {
      const side = pos.side === "buy" ? "خرید" : "فروش";
      const how = reason === "sl" && pos.trailPips !== null ? "با حد ضرر متحرک بسته شد" : CLOSE_LABEL[reason];
      this.notice(
        acc,
        reason === "tp" ? "success" : reason === "sl" ? "warn" : "error",
        level && partial
          ? `حد سود مرحله‌ای ${price.toFixed(inst.digits)}: ${vol} لات از پوزیشن ${side} ${pos.symbol} بسته شد: ${money(delta)}؛ ${remaining} لات باز است.`
          : `پوزیشن ${side} ${pos.symbol} (${vol} لات) ${how}: ${money(delta)}`,
      );
    }
    if (voidedCents > 0) {
      this.notice(
        acc,
        "warn",
        `${money(voidedCents)} سود پوزیشن ${pos.symbol} محاسبه نشد: معامله کمتر از ${faNum(SHORT_TRADE_SECONDS)} ثانیه پس از باز شدن بسته شد.`,
      );
    }
    this.changed(acc);
    return { id: closedId, profitCents, voidedProfitCents: voidedCents, commissionCents, price, volume: vol };
  }

  private dropOrder(acc: LiveAccount, order: LiveOrder, status: "filled" | "cancelled", cancelReason: string | null, positionId: string | null = null) {
    acc.orders.delete(order.id);
    this.unindex(acc, order.symbol);
    const doneAt = new Date(this.now());
    this.write(acc, async (db) => {
      await db.update(tradeOrders).set({ status, cancelReason, positionId, doneAt }).where(eq(tradeOrders.id, order.id));
    });
  }

  private fill(acc: LiveAccount, order: LiveOrder, q: Quote) {
    const inst = INSTRUMENT_MAP[order.symbol];
    const side = pendingSide(order.type);
    const price = openPriceOf(side, q);
    try {
      this.assertMargin(acc, inst, order.volume, price);
    } catch (e) {
      this.dropOrder(acc, order, "cancelled", (e as Error).message);
      this.notice(acc, "warn", `سفارش ${order.symbol} لغو شد: ${(e as Error).message}`);
      this.changed(acc);
      return;
    }
    const pos = this.openPosition(acc, { symbol: order.symbol, side, volume: order.volume, openPrice: price, sl: order.sl, tp: order.tp }, order.id, order.client);
    this.dropOrder(acc, order, "filled", null, pos.id);
    this.notice(acc, "info", `سفارش ${side === "buy" ? "خرید" : "فروش"} ${order.symbol} در قیمت ${price.toFixed(inst.digits)} اجرا شد.`);
  }

  private onQuote(q: Quote) {
    const ids = new Set(this.bySymbol.get(q.symbol) ?? []);
    for (const symbol of CONVERTED_BY.get(q.symbol) ?? []) {
      for (const id of this.bySymbol.get(symbol) ?? []) {
        if (ids.has(id)) continue;
        const acc = this.accounts.get(id);
        if (acc && hasPositionIn(acc, symbol)) ids.add(id);
      }
    }
    for (const id of ids) {
      const acc = this.accounts.get(id);
      if (acc) this.evaluate(acc, q);
    }
  }

  private evaluate(acc: LiveAccount, q?: Quote) {
    if (acc.status !== "active") return;
    if (acc.tournament && this.now() >= acc.tournament.endsAt) {
      this.endTournament(acc);
      return;
    }
    if (acc.roundEndsAt !== null && this.now() >= acc.roundEndsAt) {
      this.expire(acc);
      return;
    }
    this.rollDay(acc);
    if (q) {
      const news = acc.newsRule ? activeNewsFor(this.news, q.symbol, this.now()) : null;
      let closed = news ? this.closeForNews(acc, news, q.symbol) : false;
      for (const order of [...acc.orders.values()]) {
        if (!news && order.symbol === q.symbol && pendingTriggered(order.type, order.price, q)) this.fill(acc, order, q);
      }
      for (const pos of [...acc.positions.values()]) {
        if (pos.symbol !== q.symbol) continue;
        if (pos.trailPips !== null) {
          const next = trailedStop(INSTRUMENT_MAP[pos.symbol], pos.side, pos.sl, pos.trailPips, q);
          if (next !== null) {
            pos.sl = next;
            acc.trailed.add(pos.id);
          }
        }
        const hit = stopHit(pos.side, pos.sl, pos.tp, q);
        const px = closePriceOf(pos.side, q);
        if (hit !== "sl") {
          while (pos.tpLevels.length && tpReached(pos.side, pos.tpLevels[0].price, q) && acc.positions.has(pos.id)) {
            if (!this.close(acc, pos, px, "tp", pos.tpLevels[0].volume, true)) break;
            closed = true;
          }
        }
        if (hit && acc.positions.has(pos.id) && this.close(acc, pos, px, hit, pos.volume)) closed = true;
      }
      if (closed) this.afterClose(acc);
      if (acc.status !== "active") return;
    }
    const equity = this.equityCents(acc);
    if (equity === null) return;
    if (acc.phase === "tournament") this.trackRisk(acc, equity);
    const kind = breachOf(equity, lossFloors(acc.startCents, acc.dayStartCents, acc.rules));
    if (kind) {
      if (acc.phase === "demo") this.refill(acc);
      else this.breach(acc, kind, equity);
      return;
    }
    const floating = this.floatingRule(acc);
    if (floating && acc.positions.size && acc.balanceCents - equity >= floating.limitCents) {
      this.floatingRiskReached(acc, equity, floating);
      return;
    }
    const cap = this.capCents(acc);
    if (cap !== null && acc.positions.size && equity >= cap) {
      this.capProfit(acc);
      return;
    }
    const goal = this.roundGoalCents(acc);
    if (goal !== null && equity >= goal) {
      this.reachTarget(acc);
      return;
    }
    if (acc.positions.size && this.now() - acc.lastEquityWrite > EQUITY_WRITE_MS) this.persistEquity(acc, equity);
    if (acc.positions.size) this.changed(acc);
  }

  private persistEquity(acc: LiveAccount, equity: number) {
    this.saveTrailed(acc);
    acc.lastEquityWrite = this.now();
    const at = new Date(acc.lastEquityWrite);
    const dd = acc.ddDirty
      ? { maxDrawdownBp: acc.ddBp, maxDailyDrawdownBp: acc.dailyDdBp, peakEquityCents: acc.peakCents, maxTrailingDrawdownBp: acc.trailBp }
      : {};
    acc.ddDirty = false;
    const worst = acc.phase === "tournament" ? [...acc.positions.values()].map((p) => ({ id: p.id, worstCents: p.worstCents })) : [];
    this.queueEquity(acc.id, { equity, at, dd: dd as Record<string, number>, worst });
  }

  private trackRisk(acc: LiveAccount, equity: number) {
    const dd = acc.startCents > 0 ? Math.max(0, Math.floor(((acc.startCents - equity) * 10_000) / acc.startCents)) : 0;
    const daily = acc.dayStartCents > 0 ? Math.max(0, Math.floor(((acc.dayStartCents - equity) * 10_000) / acc.dayStartCents)) : 0;
    if (dd > acc.ddBp) {
      acc.ddBp = dd;
      acc.ddDirty = true;
    }
    if (daily > acc.dailyDdBp) {
      acc.dailyDdBp = daily;
      acc.ddDirty = true;
    }
    if (equity > acc.peakCents) {
      acc.peakCents = equity;
      acc.ddDirty = true;
    }
    const trail = acc.peakCents > 0 ? Math.max(0, Math.floor(((acc.peakCents - equity) * 10_000) / acc.peakCents)) : 0;
    if (trail > acc.trailBp) {
      acc.trailBp = trail;
      acc.ddDirty = true;
    }
    for (const p of acc.positions.values()) {
      const pr = this.positionProfit(p);
      if (pr && pr.profitCents < (p.worstCents ?? 0)) p.worstCents = pr.profitCents;
    }
  }

  private endTournament(acc: LiveAccount) {
    if (!acc.positions.size && !acc.orders.size) return;
    for (const pos of [...acc.positions.values()]) {
      const q = this.hub.quote(pos.symbol);
      if (q) this.close(acc, pos, closePriceOf(pos.side, q), "tournament_end", pos.volume);
    }
    for (const order of [...acc.orders.values()]) this.dropOrder(acc, order, "cancelled", "پایان تورنومنت");
    if (acc.positions.size === 0) this.persistEquity(acc, acc.balanceCents);
    this.changed(acc);
  }

  private saveTrailed(acc: LiveAccount) {
    if (acc.trailed.size === 0) return;
    const moved = [...acc.trailed].map((id) => acc.positions.get(id)).filter((p): p is LivePosition => Boolean(p));
    acc.trailed.clear();
    const stops = moved.map((p) => ({ id: p.id, sl: p.sl }));
    this.write(acc, async (db) => {
      for (const { id, sl } of stops) await db.update(positions).set({ sl }).where(eq(positions.id, id));
    });
  }

  private afterClose(acc: LiveAccount) {
    if (acc.phase === "tournament") {
      if (acc.positions.size === 0) {
        this.trackRisk(acc, acc.balanceCents);
        this.persistEquity(acc, acc.balanceCents);
      }
      return;
    }
    if (acc.phase === "demo") {
      if (acc.balanceCents <= 0) this.refill(acc);
      else if (acc.positions.size === 0) this.persistEquity(acc, acc.balanceCents);
      return;
    }
    const cap = this.capCents(acc);
    if (acc.status === "active" && cap !== null && acc.balanceCents > cap) this.capProfit(acc);
    if (acc.positions.size === 0) this.persistEquity(acc, acc.balanceCents);
    this.checkTarget(acc);
  }

  private capProfit(acc: LiveAccount) {
    const pct = this.capPct(acc);
    if (pct === null) return;
    const cap = profitCapCents(acc.dayStartCents, pct);
    const capText = riskPctText(pct);
    for (const pos of [...acc.positions.values()]) {
      const q = this.hub.quote(pos.symbol);
      if (q) this.close(acc, pos, closePriceOf(pos.side, q), "profit_cap", pos.volume);
    }
    for (const order of [...acc.orders.values()]) this.dropOrder(acc, order, "cancelled", `سقف سود روزانه (${capText})`);
    if (acc.positions.size) return;
    const excess = Math.max(0, acc.balanceCents - cap);
    const day = acc.dayKey;
    const firstTime = acc.capDay !== day;
    acc.capDay = day;
    acc.balanceCents -= excess;
    if (excess > 0 || firstTime) {
      const reason = `سود بیش از سقف سود روزانه (${capText} بالانس ابتدای روز) کسر شد`;
      this.write(acc, async (db) => {
        await db.transaction(async (tx) => {
          if (excess > 0) {
            await tx.insert(balanceAdjustments).values({ accountId: acc.id, amountCents: -excess, reason });
            await tx
              .update(tradingAccounts)
              .set({ balanceCents: sql`coalesce(${tradingAccounts.balanceCents}, ${acc.startCents}) - ${excess}`, profitCapDay: day })
              .where(eq(tradingAccounts.id, acc.id));
          } else {
            await tx.update(tradingAccounts).set({ profitCapDay: day }).where(eq(tradingAccounts.id, acc.id));
          }
        });
      });
    }
    if (firstTime) {
      this.notice(
        acc,
        "warn",
        `سقف سود روزانه (${capText}) رسید: همه معاملات بسته شد${excess > 0 ? ` و ${money(excess)} سود مازاد کسر شد` : ""}. معامله از شروع روز معاملاتی بعد دوباره ممکن است.`,
      );
    } else if (excess > 0) {
      this.notice(acc, "warn", `${money(excess)} سود بیش از سقف سود روزانه کسر شد.`);
    }
    this.persistEquity(acc, acc.balanceCents);
    this.changed(acc);
  }

  private refill(acc: LiveAccount) {
    for (const pos of [...acc.positions.values()]) {
      const q = this.hub.quote(pos.symbol);
      if (q) this.close(acc, pos, closePriceOf(pos.side, q), "demo_refill", pos.volume);
    }
    for (const order of [...acc.orders.values()]) this.dropOrder(acc, order, "cancelled", "شارژ دوباره حساب دمو");
    if (acc.positions.size) return;
    const added = acc.startCents - acc.balanceCents;
    acc.balanceCents = acc.startCents;
    acc.dayStartCents = acc.startCents;
    const start = acc.startCents;
    const day = acc.dayKey;
    const at = new Date(this.now());
    this.write(acc, async (db) => {
      await db.transaction(async (tx) => {
        await tx.insert(balanceAdjustments).values({ accountId: acc.id, amountCents: added, reason: "شارژ دوباره حساب دمو" });
        await tx
          .update(tradingAccounts)
          .set({ balanceCents: start, balanceUpdatedAt: at, dayKey: day, dayStartBalanceCents: start })
          .where(eq(tradingAccounts.id, acc.id));
      });
    });
    this.notice(acc, "info", `موجودی حساب دمو تمام شد و دوباره ${money(start)} شارژ شد.`);
    this.persistEquity(acc, start);
    this.changed(acc);
  }

  private rollDay(acc: LiveAccount) {
    const key = this.dayKey();
    if (key === acc.dayKey) return;
    acc.dayKey = key;
    acc.dayStartCents = acc.balanceCents;
    const dayStart = acc.dayStartCents;
    this.write(acc, async (db) => {
      await db.update(tradingAccounts).set({ dayKey: key, dayStartBalanceCents: dayStart }).where(eq(tradingAccounts.id, acc.id));
    });
    this.changed(acc);
  }

  private checkTarget(acc: LiveAccount) {
    if (isTargetPhase(acc.phase)) {
      const goal = this.roundGoalCents(acc);
      const equity = this.equityCents(acc);
      if (goal !== null && equity !== null && equity >= goal) this.reachTarget(acc);
      return;
    }
    const target = acc.rules.target;
    if (target === null || acc.targetReachedAt || acc.status !== "active") return;
    if (acc.balanceCents < Math.round(acc.startCents * (1 + target / 100))) return;
    if (acc.tradingDays.size < acc.rules.minTradingDays) return;
    acc.targetReachedAt = this.now();
    const at = new Date(acc.targetReachedAt);
    this.write(acc, async (db) => {
      await db.update(tradingAccounts).set({ targetReachedAt: at }).where(eq(tradingAccounts.id, acc.id));
    });
    this.notice(
      acc,
      "success",
      `هدف سود ${PHASE_LABEL[acc.phase]} رسید. پوزیشن‌ها را ببندید و از بخش تیکت‌ها پاس شدن را با انتخاب همین حساب اعلام کنید.`,
    );
    this.changed(acc);
  }


  private roundGoalCents(acc: LiveAccount): number | null {
    if (!isTargetPhase(acc.phase) || acc.status !== "active" || acc.rules.target === null) return null;
    return Math.round(acc.startCents * (1 + acc.rules.target / 100));
  }

  private reachTarget(acc: LiveAccount) {
    const goal = this.roundGoalCents(acc);
    if (goal === null) return;
    for (const pos of [...acc.positions.values()]) {
      const q = this.hub.quote(pos.symbol);
      if (q) this.close(acc, pos, closePriceOf(pos.side, q), "target", pos.volume);
    }
    if (acc.positions.size) return;
    for (const order of [...acc.orders.values()]) this.dropOrder(acc, order, "cancelled", "رسیدن به هدف چالش");
    if (acc.balanceCents < goal) {
      this.persistEquity(acc, acc.balanceCents);
      this.notice(acc, "warn", `معاملات با رسیدن به هدف بسته شد، اما سود معاملات کوتاه‌تر از ${faNum(SHORT_TRADE_SECONDS)} ثانیه حساب نمی‌شود و بالانس به هدف (${money(goal)}) نرسید؛ ادامه دهید.`);
      this.changed(acc);
      return;
    }
    const payout = acc.phase === "target2";
    acc.status = "passed";
    acc.statusNote = null;
    acc.targetReachedAt = this.now();
    const balance = acc.balanceCents;
    const at = new Date(this.now());
    this.write(acc, async (db) => {
      await db.update(tradingAccounts).set({ equityCents: balance, equityUpdatedAt: at, targetReachedAt: at }).where(eq(tradingAccounts.id, acc.id));
      await passTargetRound(db, acc.id, null);
    });
    const prize = targetPrizeCents(acc.startCents / 100, { phase2Target: acc.rules.target ?? undefined });
    this.notice(
      acc,
      "success",
      payout
        ? `تبریک! به هدف مرحله پرداخت رسیدید و همه معاملات بسته شد. جایزه ${money(prize)} را از داشبورد ← چالش هدف درخواست کنید.`
        : "تبریک! به هدف مرحله چالش رسیدید و همه معاملات بسته شد. حساب مرحله پرداخت صادر شد؛ از داشبورد ← چالش هدف واردش شوید.",
    );
    this.changed(acc);
  }

  private closeForNews(acc: LiveAccount, e: NewsItem, symbol: string): boolean {
    const q = this.hub.quote(symbol);
    if (!q) return false;
    let closed = false;
    for (const pos of [...acc.positions.values()]) {
      if (pos.symbol === symbol && this.close(acc, pos, closePriceOf(pos.side, q), "news", pos.volume)) closed = true;
    }
    if (closed) this.notice(acc, "warn", `${newsName(e)}: معاملات باز ${symbol} بسته شد و تا ساعت ${newsClock(newsWindow(e.at).to)} معامله روی آن ممکن نیست.`);
    return closed;
  }

  private closeForNewsAll(acc: LiveAccount) {
    if (!acc.newsRule || !acc.positions.size) return;
    let closed = false;
    for (const symbol of new Set([...acc.positions.values()].map((p) => p.symbol))) {
      const e = activeNewsFor(this.news, symbol, this.now());
      if (e && this.closeForNews(acc, e, symbol)) closed = true;
    }
    if (closed) this.afterClose(acc);
  }

  private newsRuleOf(newsPhases: string, phase: Phase): boolean {
    return (parseRiskPhases(newsPhases) as string[]).includes(phase);
  }

  private async readNews() {
    const now = this.now();
    this.newsReadAt = now;
    const rows = await this.db
      .select({ id: newsEvents.id, at: newsEvents.at, currency: newsEvents.currency, title: newsEvents.title })
      .from(newsEvents)
      .where(between(newsEvents.at, new Date(now - NEWS_WINDOW_MS - 60_000), new Date(now + NEWS_AHEAD_MS)))
      .orderBy(asc(newsEvents.at));
    this.news = rows.map((r) => ({ ...r, at: +r.at }));
  }

  private expire(acc: LiveAccount) {
    if (acc.status !== "active") return;
    this.fail(acc, "expired", `مهلت ${faNum(TARGET_ROUND_DAYS)} روزه ${PHASE_LABEL[acc.phase]} بدون رسیدن به هدف تمام شد.`, "پایان مهلت مرحله");
  }

  private breach(acc: LiveAccount, kind: "daily" | "total", equity: number) {
    const floors = lossFloors(acc.startCents, acc.dayStartCents, acc.rules);
    const floor = kind === "daily" ? floors.daily : floors.total;
    this.fail(acc, "breach", `عبور از حد ضرر ${kind === "daily" ? "روزانه" : "کلی"}: اکوییتی به ${money(equity)} رسید (حد مجاز ${money(floor)}).`, "عبور از حد ضرر چالش");
  }

  private floatingRiskReached(acc: LiveAccount, equity: number, rule: NonNullable<AccountSnapshot["floatingRisk"]>) {
    const what = `ضرر شناور پوزیشن‌های باز به ${money(acc.balanceCents - equity)} رسید (حد ریسک شناور: ${riskPctText(rule.pct)} بالانس، ${money(rule.limitCents)})`;
    if (rule.action === "fail") {
      this.fail(acc, "floating_risk", `عبور از حد ریسک شناور: ${what}.`, "عبور از حد ریسک شناور");
      return;
    }
    for (const pos of [...acc.positions.values()]) {
      const q = this.hub.quote(pos.symbol);
      if (q) this.close(acc, pos, closePriceOf(pos.side, q), "floating_risk", pos.volume);
    }
    this.notice(acc, "warn", `${what}؛ همه پوزیشن‌های باز بسته شد.`);
    this.afterClose(acc);
    this.changed(acc);
  }

  private fail(acc: LiveAccount, reason: CloseReason, note: string, cancelReason: string) {
    for (const pos of [...acc.positions.values()]) {
      const q = this.hub.quote(pos.symbol);
      if (q) this.close(acc, pos, closePriceOf(pos.side, q), reason, pos.volume);
    }
    for (const order of [...acc.orders.values()]) this.dropOrder(acc, order, "cancelled", cancelReason);
    acc.status = "failed";
    acc.statusNote = note;
    const balance = acc.balanceCents;
    const failedAt = new Date(this.now());
    this.write(acc, async (db) => {
      await db
        .update(tradingAccounts)
        .set({ status: "failed", statusNote: note, failedAt, equityCents: balance, equityUpdatedAt: failedAt })
        .where(and(eq(tradingAccounts.id, acc.id), eq(tradingAccounts.status, "active")));
      await logActivity(db, {
        actorId: null,
        action: "account.breached",
        entityType: "account",
        entityId: acc.id,
        summary: `حساب ${acc.login ?? ""} (${PHASE_LABEL[acc.phase]}) ناموفق شد: ${note}`,
      });
    });
    this.notice(acc, "error", `این حساب ناموفق شد. ${note}`);
    this.changed(acc);
  }


  private capPct(acc: LiveAccount): number | null {
    return limitPct(acc.risk.profitCap, acc.phase);
  }

  private capCents(acc: LiveAccount): number | null {
    const pct = this.capPct(acc);
    return pct === null ? null : profitCapCents(acc.dayStartCents, pct);
  }

  private floatingRule(acc: LiveAccount): AccountSnapshot["floatingRisk"] {
    const rule = acc.risk.floatingRisk;
    const pct = limitPct(rule, acc.phase);
    return pct === null || !rule ? null : { pct, limitCents: Math.round((acc.balanceCents * pct) / 100), action: rule.action };
  }


  async sync() {
    if (this.now() - this.newsReadAt >= NEWS_SYNC_MS) {
      const before = JSON.stringify(this.news);
      await this.readNews();
      if (JSON.stringify(this.news) !== before) for (const acc of this.accounts.values()) if (acc.newsRule) this.changed(acc);
    }
    if (this.now() - this.lastSweep >= EXPIRY_SWEEP_MS) {
      this.lastSweep = this.now();
      await expireIdleTargetRounds(this.db, new Date(this.now()), [...this.accounts.keys()]);
    }
    const ids = [...this.accounts.keys()];
    if (ids.length === 0) return;
    const rows = await this.db
      .select({ id: tradingAccounts.id, status: tradingAccounts.status, statusNote: tradingAccounts.statusNote, balanceCents: tradingAccounts.balanceCents, risk: RISK_COLUMNS })
      .from(tradingAccounts)
      .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
      .where(inArray(tradingAccounts.id, ids));
    const inTournament = ids.filter((id) => this.accounts.get(id)?.phase === "tournament");
    const windows = await this.tournamentWindows(inTournament);
    for (const id of inTournament) {
      const acc = this.accounts.get(id);
      if (acc) acc.tournament = windows.get(id) ?? acc.tournament;
    }
    const found = new Set(rows.map((r) => r.id));
    for (const id of ids) if (!found.has(id) && this.accounts.get(id)?.pendingWrites === 0) await this.release([id]);
    for (const row of rows) {
      const acc = this.accounts.get(row.id);
      if (!acc) continue;
      const risk = planRiskLimits(row.risk);
      const newsRule = this.newsRuleOf(row.risk.newsPhases, acc.phase);
      if (JSON.stringify(risk) !== JSON.stringify(acc.risk) || newsRule !== acc.newsRule) {
        acc.risk = risk;
        acc.newsRule = newsRule;
        this.changed(acc);
      }
      if (row.status !== acc.status) {
        const wasActive = acc.status === "active";
        acc.status = row.status;
        acc.statusNote = row.statusNote;
        if (wasActive && row.status !== "active") {
          for (const pos of [...acc.positions.values()]) {
            const q = this.hub.quote(pos.symbol);
            if (q) this.close(acc, pos, closePriceOf(pos.side, q), "admin", pos.volume);
          }
          for (const order of [...acc.orders.values()]) this.dropOrder(acc, order, "cancelled", "تغییر وضعیت حساب توسط پشتیبانی");
          this.notice(acc, "warn", "وضعیت این حساب توسط پشتیبانی تغییر کرد و معاملات باز آن بسته شد.");
        }
        this.changed(acc);
      }
      if (acc.pendingWrites === 0 && row.balanceCents != null && row.balanceCents !== acc.balanceCents) {
        acc.balanceCents = row.balanceCents;
        this.changed(acc);
      }
      if (acc.status === "active" && acc.tournament && this.now() >= acc.tournament.endsAt) this.endTournament(acc);
      if (acc.status === "active" && acc.roundEndsAt !== null && this.now() >= acc.roundEndsAt) this.expire(acc);
      if (acc.status === "active") {
        this.rollDay(acc);
        this.closeForNewsAll(acc);
        this.checkTarget(acc);
        const equity = this.equityCents(acc);
        if (equity !== null && acc.positions.size && this.now() - acc.lastEquityWrite > EQUITY_WRITE_MS) this.persistEquity(acc, equity);
      }
      if (!acc.positions.size && !acc.orders.size && !this.listeners.has(acc.id) && acc.pendingWrites === 0) this.accounts.delete(acc.id);
    }
  }
}
