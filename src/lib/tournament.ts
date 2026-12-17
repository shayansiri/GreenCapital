import { faNum, pct } from "./format";


export const NUMBER_CRITERIA = [
  "minProfitPct",
  "minTrades",
  "maxDrawdownPct",
  "maxDailyDrawdownPct",
  "maxTrailingDrawdownPct",
  "minProfitFactor",
  "minTradingDays",
  "maxRiskPerTradePct",
] as const;
export type NumberCriterion = (typeof NUMBER_CRITERIA)[number];
export type CriterionKey = NumberCriterion | "requireClean";

export type Criteria = Record<NumberCriterion, number | null> & {
  requireClean: boolean;
  off: NumberCriterion[];
};

export const isOn = (c: Criteria, k: CriterionKey) => (k === "requireClean" ? c.requireClean : c[k] !== null && !c.off.includes(k));

export type UnqualifiedPolicy = "next_rank" | "rollover";
export type FraudPolicy = "confirmed" | "open";

export type TournamentRules = {
  jackpot: Criteria;
  secondary: Criteria;
  secondarySplits: number[];
  perks: string[];
  perksNeedQualification: boolean;
  unqualifiedPolicy: UnqualifiedPolicy;
  fraudPolicy: FraudPolicy;
  earlyBonus: EarlyBonus;
  lossLimits: { dailyPct: number | null; totalPct: number | null };
  retries: number;
};

export type EarlyBonus = { count: number; planId: string | null; accountSize: number | null; planName: string | null };
export const NO_EARLY_BONUS: EarlyBonus = { count: 0, planId: null, accountSize: null, planName: null };

export const DEFAULT_RULES: TournamentRules = {
  jackpot: {
    minProfitPct: 20,
    minTrades: 40,
    maxDrawdownPct: 4,
    maxDailyDrawdownPct: 2,
    maxTrailingDrawdownPct: 5,
    minProfitFactor: 2.5,
    minTradingDays: 15,
    maxRiskPerTradePct: 0.5,
    requireClean: true,
    off: [],
  },
  secondary: {
    minProfitPct: 5,
    minTrades: 20,
    maxDrawdownPct: 8,
    maxDailyDrawdownPct: 3,
    maxTrailingDrawdownPct: 10,
    minProfitFactor: 1.5,
    minTradingDays: 10,
    maxRiskPerTradePct: 1,
    requireClean: true,
    off: [],
  },
  secondarySplits: [40, 30, 20, 10],
  perks: [],
  perksNeedQualification: true,
  unqualifiedPolicy: "next_rank",
  fraudPolicy: "open",
  earlyBonus: NO_EARLY_BONUS,
  lossLimits: { dailyPct: null, totalPct: null },
  retries: 0,
};

function parseCriteria(raw: Partial<Criteria> | undefined, fallback: Criteria): Criteria {
  if (!raw || typeof raw !== "object") return fallback;
  const out = { ...fallback, ...raw } as Criteria;
  const off = Array.isArray(raw.off) ? raw.off.filter((k): k is NumberCriterion => (NUMBER_CRITERIA as readonly string[]).includes(k)) : [];
  for (const k of NUMBER_CRITERIA) {
    if (!(k in raw)) out[k] = null;
    else if (typeof out[k] !== "number" || !Number.isFinite(out[k])) out[k] = null;
  }
  return { ...out, requireClean: raw.requireClean ?? fallback.requireClean, off };
}

export function parseRules(text: string | null | undefined): TournamentRules {
  let raw: Partial<TournamentRules> = {};
  try {
    raw = text ? (JSON.parse(text) as Partial<TournamentRules>) : {};
  } catch {
    raw = {};
  }
  return {
    jackpot: parseCriteria(raw.jackpot, DEFAULT_RULES.jackpot),
    secondary: parseCriteria(raw.secondary, DEFAULT_RULES.secondary),
    secondarySplits: Array.isArray(raw.secondarySplits) ? raw.secondarySplits : DEFAULT_RULES.secondarySplits,
    perks: Array.isArray(raw.perks) ? raw.perks : DEFAULT_RULES.perks,
    perksNeedQualification: raw.perksNeedQualification ?? DEFAULT_RULES.perksNeedQualification,
    unqualifiedPolicy: raw.unqualifiedPolicy === "rollover" ? "rollover" : "next_rank",
    fraudPolicy: raw.fraudPolicy === "confirmed" ? "confirmed" : "open",
    earlyBonus: parseEarlyBonus(raw.earlyBonus),
    lossLimits: { dailyPct: pctOrNull(raw.lossLimits?.dailyPct), totalPct: pctOrNull(raw.lossLimits?.totalPct) },
    retries: Number.isInteger(raw.retries) && (raw.retries as number) > 0 ? (raw.retries as number) : 0,
  };
}

const pctOrNull = (v: unknown) => (typeof v === "number" && v > 0 && v <= 100 ? v : null);

function parseEarlyBonus(raw: Partial<EarlyBonus> | undefined): EarlyBonus {
  const count = Number(raw?.count);
  if (!raw || !Number.isInteger(count) || count <= 0 || typeof raw.planId !== "string" || !raw.planId) return NO_EARLY_BONUS;
  return { count, planId: raw.planId, accountSize: typeof raw.accountSize === "number" ? raw.accountSize : null, planName: raw.planName ?? null };
}

export function earlyBonusText(b: EarlyBonus, sizeLabel: (n: number) => string): string | null {
  if (!b.count || !b.planId) return null;
  const size = b.accountSize ? ` ${sizeLabel(b.accountSize)}ی` : "";
  return `${faNum(b.count)} نفر اول ثبت‌نام: حساب چالش دو مرحله‌ای${size} رایگان`;
}


export type TradeResult = { netCents: number; worstCents: number };

export type Metrics = {
  startCents: number;
  valueCents: number;
  profitCents: number;
  profitPct: number;
  trades: number;
  wins: number;
  profitFactor: number;
  tradingDays: number;
  maxDrawdownPct: number;
  maxDailyDrawdownPct: number;
  maxTrailingDrawdownPct: number;
  maxRiskPct: number;
  flagged: boolean;
};

export function profitFactorOf(nets: number[]): number {
  let gain = 0;
  let loss = 0;
  for (const n of nets) {
    if (n > 0) gain += n;
    else loss -= n;
  }
  if (loss === 0) return gain > 0 ? Infinity : 0;
  return gain / loss;
}

export function computeMetrics(input: {
  startCents: number;
  valueCents: number;
  trades: TradeResult[];
  openWorstCents?: number[];
  tradingDays: number;
  maxDrawdownBp: number | null;
  maxDailyDrawdownBp: number | null;
  maxTrailingDrawdownBp?: number | null;
  flagged: boolean;
}): Metrics {
  const nets = input.trades.map((t) => t.netCents);
  const worst = Math.min(0, ...input.trades.map((t) => t.worstCents), ...(input.openWorstCents ?? []));
  const profitCents = input.valueCents - input.startCents;
  return {
    startCents: input.startCents,
    valueCents: input.valueCents,
    profitCents,
    profitPct: input.startCents > 0 ? (profitCents / input.startCents) * 100 : 0,
    trades: nets.length,
    wins: nets.filter((n) => n > 0).length,
    profitFactor: profitFactorOf(nets),
    tradingDays: input.tradingDays,
    maxDrawdownPct: (input.maxDrawdownBp ?? 0) / 100,
    maxDailyDrawdownPct: (input.maxDailyDrawdownBp ?? 0) / 100,
    maxTrailingDrawdownPct: (input.maxTrailingDrawdownBp ?? 0) / 100,
    maxRiskPct: input.startCents > 0 && worst < 0 ? (-worst / input.startCents) * 100 : 0,
    flagged: input.flagged,
  };
}


export type CriterionCheck = { key: CriterionKey; label: string; required: string; actual: string; ok: boolean };

const fmtPf = (n: number) => (n === Infinity ? "∞" : faNum(n, 2));
const r2 = (n: number) => Math.round(n * 100) / 100;

export const CRITERION_LABEL: Record<CriterionKey, string> = {
  minProfitPct: "حداقل سود خالص",
  minTrades: "حداقل تعداد معاملات",
  maxDrawdownPct: "حداکثر دراودان کل",
  maxDailyDrawdownPct: "حداکثر دراودان روزانه",
  maxTrailingDrawdownPct: "حداکثر تریلینگ دراودان",
  minProfitFactor: "حداقل پرافیت فاکتور",
  minTradingDays: "حداقل روز معاملاتی",
  maxRiskPerTradePct: "حداکثر ریسک هر معامله",
  requireClean: "رعایت قوانین ضدتقلب",
};

export const CRITERIA_KEYS: CriterionKey[] = [...NUMBER_CRITERIA, "requireClean"];

const pct2 = (n: number) => pct(n, 2);
const days = (n: number) => `${faNum(n)} روز`;

const SPEC: Record<NumberCriterion, { kind: "min" | "max"; show: (n: number) => string; of: (m: Metrics) => number; exact?: boolean }> = {
  minProfitPct: { kind: "min", show: pct2, of: (m) => m.profitPct },
  minTrades: { kind: "min", show: (n) => faNum(n), of: (m) => m.trades, exact: true },
  maxDrawdownPct: { kind: "max", show: pct2, of: (m) => m.maxDrawdownPct },
  maxDailyDrawdownPct: { kind: "max", show: pct2, of: (m) => m.maxDailyDrawdownPct },
  maxTrailingDrawdownPct: { kind: "max", show: pct2, of: (m) => m.maxTrailingDrawdownPct },
  minProfitFactor: { kind: "min", show: fmtPf, of: (m) => m.profitFactor },
  minTradingDays: { kind: "min", show: days, of: (m) => m.tradingDays, exact: true },
  maxRiskPerTradePct: { kind: "max", show: pct2, of: (m) => m.maxRiskPct },
};

export function checkCriteria(m: Metrics, c: Criteria): CriterionCheck[] {
  const out: CriterionCheck[] = [];
  for (const key of NUMBER_CRITERIA) {
    if (!isOn(c, key)) continue;
    const spec = SPEC[key];
    const need = c[key]!;
    const raw = spec.of(m);
    const has = raw === Infinity || spec.exact ? raw : r2(raw);
    const ok = spec.kind === "min" ? has >= need : has <= need;
    out.push({ key, label: CRITERION_LABEL[key], required: spec.show(need), actual: spec.show(has), ok });
  }
  if (c.requireClean) out.push({ key: "requireClean", label: CRITERION_LABEL.requireClean, required: "اجباری", actual: m.flagged ? "هشدار تقلب" : "بدون هشدار", ok: !m.flagged });
  return out;
}

export const meets = (m: Metrics, c: Criteria) => checkCriteria(m, c).every((x) => x.ok);

export function criteriaRows(c: Criteria): { key: CriterionKey; label: string; value: string }[] {
  const rows: { key: CriterionKey; label: string; value: string }[] = [];
  for (const key of NUMBER_CRITERIA) if (isOn(c, key)) rows.push({ key, label: CRITERION_LABEL[key], value: SPEC[key].show(c[key]!) });
  if (c.requireClean) rows.push({ key: "requireClean", label: CRITERION_LABEL.requireClean, value: "اجباری" });
  return rows;
}


export type Standing<T> = { entry: T; metrics: Metrics; rank: number; jackpotOk: boolean; secondaryOk: boolean };

export function rankEntries<T>(rows: { entry: T; metrics: Metrics }[], rules: TournamentRules): Standing<T>[] {
  return [...rows]
    .sort(
      (a, b) =>
        b.metrics.profitCents / Math.max(1, b.metrics.startCents) - a.metrics.profitCents / Math.max(1, a.metrics.startCents) ||
        a.metrics.maxDrawdownPct - b.metrics.maxDrawdownPct ||
        b.metrics.trades - a.metrics.trades,
    )
    .map((r, i) => ({ ...r, rank: i + 1, jackpotOk: meets(r.metrics, rules.jackpot), secondaryOk: meets(r.metrics, rules.secondary) }));
}

export type Pools = { jackpotCents: number; secondaryCents: number };

export function poolsOf(
  t: {
    jackpotBaseCents: number;
    secondaryBaseCents: number;
    jackpotCarryCents: number;
    secondaryCarryCents: number;
    jackpotFeePct: number;
    secondaryFeePct: number;
  },
  feesCents: number,
): Pools {
  return {
    jackpotCents: t.jackpotBaseCents + t.jackpotCarryCents + Math.floor((feesCents * t.jackpotFeePct) / 100),
    secondaryCents: t.secondaryBaseCents + t.secondaryCarryCents + Math.floor((feesCents * t.secondaryFeePct) / 100),
  };
}

export function splitPool(poolCents: number, splits: number[]): number[] {
  const shares = splits.map((s) => Math.floor((poolCents * s) / 100));
  const total = splits.reduce((a, b) => a + b, 0);
  if (shares.length && Math.abs(total - 100) < 1e-9) shares[0] += poolCents - shares.reduce((a, b) => a + b, 0);
  return shares;
}

export type Award = {
  rank: number;
  kind: "jackpot" | "secondary";
  entryId: string | null;
  qualified: boolean;
  shareCents: number;
  prizeCents: number;
  perk: string | null;
  passedCents: number;
};

export type Allocation = {
  awards: Award[];
  rolloverJackpotCents: number;
  rolloverSecondaryCents: number;
  paidCents: number;
};

export function allocatePrizes(standings: Standing<{ id: string }>[], rules: TournamentRules, pools: Pools): Allocation {
  const byRank = new Map(standings.map((s) => [s.rank, s]));
  const awards: Award[] = [];

  const first = byRank.get(1);
  const jackpotWon = Boolean(first?.jackpotOk) && pools.jackpotCents > 0;
  awards.push({
    rank: 1,
    kind: "jackpot",
    entryId: first?.entry.id ?? null,
    qualified: Boolean(first?.jackpotOk),
    shareCents: pools.jackpotCents,
    prizeCents: jackpotWon ? pools.jackpotCents : 0,
    perk: null,
    passedCents: jackpotWon ? 0 : pools.jackpotCents,
  });

  const shares = splitPool(pools.secondaryCents, rules.secondarySplits);
  let carried = 0;
  let rollover = 0;
  shares.forEach((share, i) => {
    const rank = i + 2;
    const s = byRank.get(rank);
    const qualified = Boolean(s?.secondaryOk);
    const amount = share + carried;
    carried = 0;
    const perk = rules.perks[i]?.trim() || null;
    if (qualified) {
      awards.push({ rank, kind: "secondary", entryId: s!.entry.id, qualified, shareCents: share, prizeCents: amount, perk, passedCents: 0 });
      return;
    }
    if (rules.unqualifiedPolicy === "next_rank") carried = amount;
    else rollover += amount;
    awards.push({
      rank,
      kind: "secondary",
      entryId: s?.entry.id ?? null,
      qualified,
      shareCents: share,
      prizeCents: 0,
      perk: s && !rules.perksNeedQualification ? perk : null,
      passedCents: amount,
    });
  });
  rollover += carried;

  const paidCents = awards.reduce((a, w) => a + w.prizeCents, 0);
  return { awards, rolloverJackpotCents: jackpotWon ? 0 : pools.jackpotCents, rolloverSecondaryCents: rollover, paidCents };
}

export function publicName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ? `${parts[0].slice(0, 12)}` : "معامله‌گر";
  return `${parts[0]} ${parts[1].slice(0, 1)}.`;
}

export const ordinalFa = (rank: number) =>
  ["", "اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم", "دهم"][rank] ?? `${faNum(rank)}م`;
