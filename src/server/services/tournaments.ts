import { and, asc, desc, eq, inArray, isNotNull, like, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "@/server/db";
import {
  fraudAlerts,
  fraudAlertUsers,
  orders,
  plans,
  positions,
  tournamentEntries,
  tournaments,
  tradeOrders,
  tradingAccounts,
  users,
  type Tournament,
  type TournamentEntry,
} from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { faDateTime, money, toAsciiDigits } from "@/lib/format";
import { dayKeyOf } from "@/lib/trading/math";
import {
  allocatePrizes,
  checkCriteria,
  computeMetrics,
  CRITERION_LABEL,
  NO_EARLY_BONUS,
  NUMBER_CRITERIA,
  parseRules,
  poolsOf,
  publicName,
  rankEntries,
  type Allocation,
  type Criteria,
  type Metrics,
  type Pools,
  type TournamentRules,
} from "@/lib/tournament";
import { PAYOUT_METHODS, TERMS_VERSION } from "@/config/business";
import { tradingConfig } from "@/server/trading/config";
import { logActivity } from "./activity";
import { HIDDEN_PLAN_IDS } from "./plans";
import { getSiteSettings } from "./site-settings";
import { failOrder, finishNowPaymentsPayment, finishTetraminatorPayment, paymentOptions, takePayment, type PurchaseOptions, type PurchaseResult } from "./orders";
import { TETRAMINATOR_PAY_MINUTES } from "@/server/tetraminator";
import { assertJackpotOpen } from "./jackpot-visibility";
import { ensureTournamentPlan, retryState, retryTournament, TOURNAMENT_PLAN_ID, tournamentRulesSnapshot } from "./tournament-accounts";

export { TOURNAMENT_PLAN_ID, retryState, retryTournament };


export type TournamentPhase = "draft" | "upcoming" | "running" | "ended" | "finalized" | "published" | "cancelled";

export function phaseOf(t: Pick<Tournament, "status" | "startsAt" | "endsAt">, now = new Date()): TournamentPhase {
  if (t.status !== "open") return t.status;
  if (now < t.startsAt) return "upcoming";
  if (now < t.endsAt) return "running";
  return "ended";
}

export const PHASE_FA: Record<TournamentPhase, string> = {
  draft: "پیش‌نویس",
  upcoming: "ثبت‌نام · شروع نشده",
  running: "در حال برگزاری",
  ended: "پایان‌یافته · در انتظار نتایج",
  finalized: "نتایج محاسبه شد · منتشر نشده",
  published: "نتایج اعلام شد",
  cancelled: "لغو شده",
};

export function registrationOpen(t: Tournament, entries: number, now = new Date()): { open: boolean; reason?: string } {
  if (t.status !== "open") return { open: false, reason: "ثبت‌نام این تورنومنت باز نیست." };
  const closes = t.registrationEndsAt ?? t.endsAt;
  if (now >= closes || now >= t.endsAt) return { open: false, reason: "مهلت ثبت‌نام تمام شده است." };
  if (t.maxEntries !== null && entries >= t.maxEntries) return { open: false, reason: "ظرفیت تورنومنت تکمیل شده است." };
  return { open: true };
}


const num = (min: number, max: number) =>
  z.preprocess((v) => (typeof v === "string" ? toAsciiDigits(v).replace(/[,٬\s]/g, "").replace("٫", ".") : v), z.coerce.number().min(min).max(max));
const optNum = (min: number, max: number) =>
  z.preprocess((v) => {
    if (v === null || v === undefined) return null;
    const s = toAsciiDigits(String(v)).replace(/[,٬\s]/g, "").replace("٫", ".");
    return s === "" ? null : Number(s);
  }, z.number().min(min).max(max).nullable());

const criteriaSchema = z.object({
  minProfitPct: optNum(0, 1000),
  minTrades: optNum(0, 100_000),
  maxDrawdownPct: optNum(0, 100),
  maxDailyDrawdownPct: optNum(0, 100),
  maxTrailingDrawdownPct: optNum(0, 100),
  minProfitFactor: optNum(0, 1000),
  minTradingDays: optNum(0, 366),
  maxRiskPerTradePct: optNum(0, 100),
  requireClean: z.boolean(),
  off: z.array(z.enum(NUMBER_CRITERIA)).default([]),
});

function assertComplete(c: Criteria, group: string) {
  for (const k of NUMBER_CRITERIA) {
    if (!c.off.includes(k) && c[k] === null) throw new DomainError(`مقدار «${CRITERION_LABEL[k]}» در ${group} را وارد کنید یا این شرط را غیرفعال کنید.`);
  }
}

export const tournamentInputSchema = z.object({
  name: z.string().trim().min(3, "نام تورنومنت را وارد کنید").max(80),
  description: z.string().trim().max(4000).default(""),
  startsAt: z.date({ message: "زمان شروع را وارد کنید" }),
  endsAt: z.date({ message: "زمان پایان را وارد کنید" }),
  registrationEndsAt: z.date().nullable(),
  startingBalance: num(100, 10_000_000).pipe(z.number().int("بالانس اولیه باید عدد صحیح باشد")),
  leverage: z.string().trim().regex(/^1:\d{1,4}$/, "اهرم را به شکل 1:100 وارد کنید"),
  entryFee: num(0, 1_000_000),
  maxEntries: optNum(1, 1_000_000),
  jackpotBase: num(0, 100_000_000),
  secondaryBase: num(0, 100_000_000),
  jackpotCarry: num(0, 100_000_000),
  secondaryCarry: num(0, 100_000_000),
  jackpotFeePct: num(0, 100),
  secondaryFeePct: num(0, 100),
  carriedFromId: z.string().nullable(),
  rules: z.object({
    jackpot: criteriaSchema,
    secondary: criteriaSchema,
    secondarySplits: z.array(num(0, 100)).min(1, "حداقل یک رتبه برای استخر جانبی لازم است").max(20),
    perks: z.array(z.string().trim().max(120)),
    perksNeedQualification: z.boolean(),
    unqualifiedPolicy: z.enum(["next_rank", "rollover"]),
    fraudPolicy: z.enum(["confirmed", "open"]),
    earlyBonus: z
      .object({
        count: optNum(0, 100_000).pipe(z.number().int("تعداد ثبت‌نام‌های اول باید عدد صحیح باشد").nullable()),
        planId: z.string().trim().nullable(),
      })
      .optional(),
    lossLimits: z.object({ dailyPct: optNum(0, 1000), totalPct: optNum(0, 1000) }).default({ dailyPct: null, totalPct: null }),
    retries: optNum(0, 1_000_000)
      .pipe(z.number().int("تعداد تلاش مجدد باید عدد صحیح باشد").nullable())
      .default(0),
  }),
});

export type TournamentInput = z.input<typeof tournamentInputSchema>;

const FROZEN_FIELDS = ["startsAt", "endsAt", "startingBalance", "leverage", "entryFeeCents", "jackpotFeePct", "secondaryFeePct", "rules"] as const;

function validate(raw: unknown) {
  const parsed = tournamentInputSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "اطلاعات تورنومنت معتبر نیست.");
  const d = parsed.data;
  if (d.endsAt <= d.startsAt) throw new DomainError("زمان پایان باید بعد از زمان شروع باشد.");
  if (d.registrationEndsAt && d.registrationEndsAt > d.endsAt) throw new DomainError("مهلت ثبت‌نام نمی‌تواند بعد از پایان تورنومنت باشد.");
  const splitSum = d.rules.secondarySplits.reduce((a, b) => a + b, 0);
  if (Math.abs(splitSum - 100) > 0.001) throw new DomainError(`مجموع درصدهای استخر جانبی باید ۱۰۰ باشد (اکنون ${splitSum.toLocaleString("fa-IR")}).`);
  if (d.jackpotFeePct + d.secondaryFeePct > 100) throw new DomainError("مجموع سهم دو استخر از ورودی‌ها نمی‌تواند از ۱۰۰٪ بیشتر باشد.");
  assertComplete(d.rules.jackpot, "شروط جک‌پات");
  assertComplete(d.rules.secondary, "شروط رتبه‌های بعدی");
  const count = d.rules.earlyBonus?.count ?? 0;
  const planId = d.rules.earlyBonus?.planId || null;
  if (count > 0 && !planId) throw new DomainError("برای جایزه ثبت‌نام زودهنگام، بالانس حساب چالش را انتخاب کنید.");
  const { dailyPct, totalPct } = d.rules.lossLimits;
  for (const [v, label] of [
    [dailyPct, "حد ضرر روزانه"],
    [totalPct, "حد ضرر کلی"],
  ] as const) {
    if (v !== null && (v <= 0 || v > 100)) throw new DomainError(`${label} باید بیشتر از ۰ و حداکثر ۱۰۰ درصد باشد (خالی یعنی بدون حد).`);
  }
  if (dailyPct !== null && totalPct !== null && dailyPct > totalPct) throw new DomainError("حد ضرر روزانه نمی‌تواند از حد ضرر کلی بیشتر باشد.");
  const retries = d.rules.retries ?? 0;
  if (retries > 100) throw new DomainError("تعداد تلاش مجدد حداکثر ۱۰۰ است.");
  const rules: TournamentRules = {
    ...d.rules,
    lossLimits: { dailyPct, totalPct },
    retries,
    perks: d.rules.secondarySplits.map((_, i) => d.rules.perks[i] ?? ""),
    earlyBonus: count > 0 && planId ? { count, planId, accountSize: null, planName: null } : NO_EARLY_BONUS,
  };
  return {
    name: d.name,
    description: d.description,
    startsAt: d.startsAt,
    endsAt: d.endsAt,
    registrationEndsAt: d.registrationEndsAt,
    startingBalance: d.startingBalance,
    leverage: d.leverage,
    entryFeeCents: Math.round(d.entryFee * 100),
    maxEntries: d.maxEntries,
    jackpotBaseCents: Math.round(d.jackpotBase * 100),
    secondaryBaseCents: Math.round(d.secondaryBase * 100),
    jackpotCarryCents: Math.round(d.jackpotCarry * 100),
    secondaryCarryCents: Math.round(d.secondaryCarry * 100),
    jackpotFeePct: d.jackpotFeePct,
    secondaryFeePct: d.secondaryFeePct,
    carriedFromId: d.carriedFromId,
    rules,
  };
}

export async function getTournament(ex: Executor, id: string) {
  const [t] = await ex.select().from(tournaments).where(eq(tournaments.id, id)).limit(1);
  return t ?? null;
}

async function mustGet(ex: Executor, id: string) {
  const t = await getTournament(ex, id);
  if (!t) throw new DomainError("تورنومنت پیدا نشد.");
  return t;
}

async function withBonusPlan(ex: Executor, rules: TournamentRules, stored?: TournamentRules): Promise<string> {
  const b = rules.earlyBonus;
  const was = stored?.earlyBonus;
  if (was && was.count === b.count && was.planId === b.planId) return JSON.stringify({ ...rules, earlyBonus: was });
  if (b.count > 0 && b.planId) {
    const [plan] = await ex.select().from(plans).where(eq(plans.id, b.planId)).limit(1);
    if (!plan || HIDDEN_PLAN_IDS.includes(plan.id)) throw new DomainError("حساب چالش انتخاب‌شده برای جایزه ثبت‌نام زودهنگام پیدا نشد.");
    rules = { ...rules, earlyBonus: { ...b, accountSize: plan.accountSize, planName: plan.name } };
  }
  return JSON.stringify(rules);
}

export async function saveTournament(ex: Executor, id: string | null, raw: unknown, adminId: string): Promise<string> {
  const valid = validate(raw);
  const existing = id ? await getTournament(ex, id) : null;
  const row = { ...valid, rules: await withBonusPlan(ex, valid.rules, existing ? parseRules(existing.rules) : undefined) };
  if (!id) {
    const [created] = await ex
      .insert(tournaments)
      .values({ ...row, status: "draft", createdBy: adminId })
      .returning({ id: tournaments.id });
    await logActivity(ex, { actorId: adminId, action: "tournament.created", entityType: "tournament", entityId: created.id, summary: `تورنومنت «${row.name}» ساخته شد` });
    return created.id;
  }
  const t = await mustGet(ex, id);
  if (t.status === "draft") {
    await ex.update(tournaments).set({ ...row, updatedAt: new Date() }).where(eq(tournaments.id, id));
    return id;
  }
  if (t.status !== "open") throw new DomainError("تنظیمات تورنومنتی که نتایجش محاسبه یا لغو شده تغییر نمی‌کند.");
  const changed = FROZEN_FIELDS.filter((k) => {
    if (k === "rules") return JSON.stringify(parseRules(row.rules)) !== JSON.stringify(parseRules(t.rules));
    const a = row[k];
    const b = t[k];
    return a instanceof Date && b instanceof Date ? +a !== +b : a !== b;
  });
  if (changed.length) {
    throw new DomainError("پس از باز شدن ثبت‌نام، زمان‌بندی، بالانس، اهرم، هزینه ورودی، شروط و تقسیم جوایز تغییر نمی‌کند؛ این‌ها در ابتدای مسابقه اعلام شده‌اند.");
  }
  if (row.jackpotBaseCents < t.jackpotBaseCents || row.secondaryBaseCents < t.secondaryBaseCents) {
    throw new DomainError("پس از باز شدن ثبت‌نام، مبلغ پایه جوایز فقط می‌تواند بیشتر شود.");
  }
  if (row.jackpotCarryCents !== t.jackpotCarryCents || row.secondaryCarryCents !== t.secondaryCarryCents || row.carriedFromId !== t.carriedFromId) {
    throw new DomainError("مبلغ منتقل‌شده از دوره قبل پس از باز شدن ثبت‌نام تغییر نمی‌کند.");
  }
  await ex
    .update(tournaments)
    .set({
      name: row.name,
      description: row.description,
      registrationEndsAt: row.registrationEndsAt,
      maxEntries: row.maxEntries,
      jackpotBaseCents: row.jackpotBaseCents,
      secondaryBaseCents: row.secondaryBaseCents,
      updatedAt: new Date(),
    })
    .where(eq(tournaments.id, id));
  return id;
}

export async function openTournament(ex: Executor, id: string, adminId: string, now = new Date()) {
  const t = await mustGet(ex, id);
  if (t.status !== "draft") throw new DomainError("فقط پیش‌نویس را می‌توان منتشر کرد.");
  if (t.endsAt <= now) throw new DomainError("زمان پایان این تورنومنت گذشته است؛ تاریخ‌ها را اصلاح کنید.");
  if (t.carriedFromId) {
    const [other] = await ex
      .select({ name: tournaments.name })
      .from(tournaments)
      .where(and(eq(tournaments.carriedFromId, t.carriedFromId), ne(tournaments.id, id), ne(tournaments.status, "draft"), ne(tournaments.status, "cancelled")))
      .limit(1);
    if (other) throw new DomainError(`جوایز منتقل‌شده این دوره قبلاً به تورنومنت «${other.name}» داده شده است.`);
  }
  await ensureTournamentPlan(ex);
  await ex.update(tournaments).set({ status: "open", updatedAt: now }).where(eq(tournaments.id, id));
  await logActivity(ex, { actorId: adminId, action: "tournament.opened", entityType: "tournament", entityId: id, summary: `ثبت‌نام تورنومنت «${t.name}» باز شد` });
}

export async function cancelTournament(ex: Executor, id: string, adminId: string) {
  const t = await mustGet(ex, id);
  if (t.status !== "draft" && t.status !== "open") throw new DomainError("این تورنومنت قابل لغو نیست.");
  const [active] = await ex
    .select({ n: sql<number>`count(*)` })
    .from(tournamentEntries)
    .where(and(eq(tournamentEntries.tournamentId, id), ne(tournamentEntries.status, "pending")));
  if (Number(active?.n ?? 0) > 0) throw new DomainError("این تورنومنت شرکت‌کننده دارد و لغو نمی‌شود؛ آن را تا پایان برگزار کنید.");
  await ex.update(tournaments).set({ status: "cancelled", updatedAt: new Date() }).where(eq(tournaments.id, id));
  await logActivity(ex, { actorId: adminId, action: "tournament.cancelled", entityType: "tournament", entityId: id, summary: `تورنومنت «${t.name}» لغو شد` });
}

export async function listTournaments(ex: Executor, opts: { visibleOnly?: boolean } = {}) {
  const counts = ex
    .select({ tournamentId: tournamentEntries.tournamentId, n: sql<number>`count(*)`.as("n") })
    .from(tournamentEntries)
    .where(ne(tournamentEntries.status, "pending"))
    .groupBy(tournamentEntries.tournamentId)
    .as("c");
  const rows = await ex
    .select({ t: tournaments, entries: sql<number>`coalesce(${counts.n}, 0)` })
    .from(tournaments)
    .leftJoin(counts, eq(counts.tournamentId, tournaments.id))
    .where(opts.visibleOnly ? inArray(tournaments.status, ["open", "finalized", "published"]) : undefined)
    .orderBy(desc(tournaments.startsAt));
  return rows.map((r) => ({ ...r.t, entries: Number(r.entries) }));
}

export async function pendingCarry(ex: Executor): Promise<{ fromId: string; name: string; jackpotCents: number; secondaryCents: number } | null> {
  const [last] = await ex
    .select()
    .from(tournaments)
    .where(eq(tournaments.status, "published"))
    .orderBy(desc(tournaments.endsAt))
    .limit(1);
  if (!last?.results) return null;
  const [used] = await ex
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(and(eq(tournaments.carriedFromId, last.id), ne(tournaments.status, "cancelled")))
    .limit(1);
  if (used) return null;
  const r = parseResults(last.results);
  if (!r || (r.allocation.rolloverJackpotCents === 0 && r.allocation.rolloverSecondaryCents === 0)) return null;
  return { fromId: last.id, name: last.name, jackpotCents: r.allocation.rolloverJackpotCents, secondaryCents: r.allocation.rolloverSecondaryCents };
}

export async function newTournamentDefaults(ex: Executor, now = new Date()) {
  const [last] = await ex.select().from(tournaments).orderBy(desc(tournaments.createdAt)).limit(1);
  const carry = await pendingCarry(ex);
  const start = new Date(now);
  start.setUTCDate(start.getUTCDate() + 7);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 30);
  return {
    template: last ?? null,
    startsAt: start,
    endsAt: end,
    carry,
  };
}


export type JoinInput = { userId: string; tournamentId: string; acceptRules: boolean; paymentMethod: string; ip?: string | null; origin?: string };

export async function joinTournament(ex: Executor, input: JoinInput, opts: PurchaseOptions = {}, now = new Date()): Promise<PurchaseResult> {
  if (!input.acceptRules) throw new DomainError("برای شرکت در تورنومنت باید قوانین و شروط آن را بپذیرید.");
  await assertJackpotOpen(ex);
  const t = await mustGet(ex, input.tournamentId);
  const [me] = await ex.select({ bannedAt: users.bannedAt }).from(users).where(eq(users.id, input.userId));
  if (!me || me.bannedAt) throw new DomainError("حساب کاربری شما اجازه شرکت در تورنومنت را ندارد.");

  const mine = await ex
    .select({ entry: tournamentEntries, orderStatus: orders.status, method: orders.paymentMethod })
    .from(tournamentEntries)
    .innerJoin(orders, eq(orders.id, tournamentEntries.orderId))
    .where(and(eq(tournamentEntries.tournamentId, t.id), eq(tournamentEntries.userId, input.userId)));
  if (mine.some((m) => m.entry.status !== "pending")) throw new DomainError("شما قبلاً در این تورنومنت ثبت‌نام کرده‌اید.");
  const hold = (method: string) => (method === "variza" ? 135 * 60_000 : method === "tetraminator" || method === "nowpayments" ? (TETRAMINATOR_PAY_MINUTES + 5) * 60_000 : 15 * 60_000);
  if (mine.some((m) => m.orderStatus === "pending" && now.getTime() - +m.entry.createdAt < hold(m.method))) {
    throw new DomainError("پرداخت قبلی شما برای این تورنومنت هنوز در جریان است؛ آن را از «سفارش‌ها و پرداخت» کامل کنید یا کمی بعد دوباره امتحان کنید.");
  }
  for (const m of mine) {
    if (m.orderStatus !== "pending" || m.method !== "nowpayments") continue;
    const late = await finishNowPaymentsPayment(ex, m.entry.orderId, { nowpayments: opts.nowpayments, now, fresh: true });
    if (late.paid) throw new DomainError("پرداخت قبلی شما تأیید شد و در این تورنومنت ثبت‌نام کرده‌اید.");
    if (late.state === "error") throw new DomainError(`وضعیت پرداخت قبلی شما مشخص نشد (${late.message}) چند دقیقه بعد دوباره امتحان کنید.`);
    if (late.state === "pending" && late.chosen) {
      throw new DomainError("پرداخت قبلی شما با ارز دیجیتال هنوز در جریان است؛ آن را از «سفارش‌ها و پرداخت» کامل یا لغو کنید و بعد دوباره امتحان کنید.");
    }
    await failOrder(ex, m.entry.orderId);
  }
  for (const m of mine) {
    if (m.orderStatus !== "pending" || m.method !== "tetraminator") continue;
    const late = await finishTetraminatorPayment(ex, m.entry.orderId, { tetraminator: opts.tetraminator, now });
    if (late.paid) throw new DomainError("پرداخت قبلی شما تأیید شد و در این تورنومنت ثبت‌نام کرده‌اید.");
    if (late.state === "error") throw new DomainError(`وضعیت پرداخت قبلی شما مشخص نشد (${late.message}) چند دقیقه بعد دوباره امتحان کنید.`);
    await failOrder(ex, m.entry.orderId);
  }

  const [count] = await ex
    .select({ n: sql<number>`count(*)` })
    .from(tournamentEntries)
    .where(and(eq(tournamentEntries.tournamentId, t.id), ne(tournamentEntries.status, "pending")));
  const reg = registrationOpen(t, Number(count?.n ?? 0), now);
  if (!reg.open) throw new DomainError(reg.reason!);

  const settings = await getSiteSettings(ex);
  const method =
    t.entryFeeCents === 0 ? { id: "free", label: "رایگان", kind: "demo" as const } : paymentOptions(settings).find((m) => m.id === input.paymentMethod);
  if (!method) throw new DomainError("روش پرداخت را انتخاب کنید.");

  await ensureTournamentPlan(ex);
  const stale = mine.filter((m) => m.entry.status === "pending").map((m) => m.entry.id);
  if (stale.length) await ex.delete(tournamentEntries).where(inArray(tournamentEntries.id, stale));

  const [order] = await ex
    .insert(orders)
    .values({
      userId: input.userId,
      planId: TOURNAMENT_PLAN_ID,
      amountCents: t.entryFeeCents,
      listPriceCents: t.entryFeeCents,
      paymentMethod: method.id,
      termsVersion: `${TERMS_VERSION}/T`,
      termsAcceptedAt: now,
      termsIp: input.ip ?? null,
      rulesSnapshot: JSON.stringify({ ...tournamentRulesSnapshot(t), tournament: { id: t.id, rules: parseRules(t.rules) } }),
    })
    .returning();
  await ex.insert(tournamentEntries).values({ tournamentId: t.id, userId: input.userId, orderId: order.id });
  return takePayment(ex, order, method, settings, { userId: input.userId, origin: input.origin, description: `ورودی ${t.name}` }, opts);
}


export type StandingRow = {
  entryId: string;
  userId: string;
  name: string;
  email: string;
  accountId: string | null;
  login: string | null;
  status: TournamentEntry["status"];
  disqualifiedReason: string | null;
  rank: number | null;
  metrics: Metrics;
  jackpotOk: boolean;
  secondaryOk: boolean;
  openTrades: number;
  bonus: boolean;
  attempt: number;
  lost: boolean;
};

export type Standings = {
  rows: StandingRow[];
  feesCents: number;
  pools: Pools;
  allocation: Allocation;
  openTrades: number;
};

export async function computeStandings(ex: Executor, t: Tournament): Promise<Standings> {
  const rules = parseRules(t.rules);
  const rows = await ex
    .select({ entry: tournamentEntries, name: users.name, email: users.email, account: tradingAccounts, paidCents: orders.amountCents })
    .from(tournamentEntries)
    .innerJoin(users, eq(users.id, tournamentEntries.userId))
    .innerJoin(orders, eq(orders.id, tournamentEntries.orderId))
    .leftJoin(tradingAccounts, eq(tradingAccounts.id, tournamentEntries.accountId))
    .where(and(eq(tournamentEntries.tournamentId, t.id), ne(tournamentEntries.status, "pending")))
    .orderBy(asc(tournamentEntries.createdAt));
  const feesCents = rows.reduce((a, r) => a + r.paidCents, 0);
  const accountIds = rows.map((r) => r.account?.id).filter((x): x is string => Boolean(x));
  const userIds = [...new Set(rows.map((r) => r.entry.userId))];

  const pos = accountIds.length
    ? await ex
        .select({
          accountId: positions.accountId,
          symbol: positions.symbol,
          side: positions.side,
          openTime: positions.openTime,
          openPrice: positions.openPrice,
          status: positions.status,
          profitCents: positions.profitCents,
          commissionCents: positions.commissionCents,
          worstCents: positions.worstCents,
        })
        .from(positions)
        .where(inArray(positions.accountId, accountIds))
    : [];
  const statuses = rules.fraudPolicy === "open" ? (["new", "confirmed"] as const) : (["confirmed"] as const);
  const flaggedRows = userIds.length
    ? await ex
        .selectDistinct({ userId: fraudAlertUsers.userId })
        .from(fraudAlertUsers)
        .innerJoin(fraudAlerts, eq(fraudAlerts.id, fraudAlertUsers.alertId))
        .where(and(inArray(fraudAlertUsers.userId, userIds), inArray(fraudAlerts.status, [...statuses])))
    : [];
  const flagged = new Set(flaggedRows.map((r) => r.userId));

  type Acc = { trades: Map<string, { netCents: number; worstCents: number }>; openWorst: number[]; days: Set<string>; open: number };
  const byAccount = new Map<string, Acc>();
  for (const p of pos) {
    let a = byAccount.get(p.accountId);
    if (!a) byAccount.set(p.accountId, (a = { trades: new Map(), openWorst: [], days: new Set(), open: 0 }));
    a.days.add(dayKeyOf(+p.openTime, tradingConfig.tradingDayTimeZone));
    if (p.status === "open") {
      a.open++;
      a.openWorst.push(p.worstCents ?? 0);
      continue;
    }
    const key = `${p.symbol}|${p.side}|${+p.openTime}|${p.openPrice}`;
    const tr = a.trades.get(key) ?? { netCents: 0, worstCents: 0 };
    tr.netCents += (p.profitCents ?? 0) - p.commissionCents;
    tr.worstCents += Math.min(0, p.worstCents ?? Math.min(0, p.profitCents ?? 0));
    a.trades.set(key, tr);
  }

  let openTrades = 0;
  const measured = rows.map((r) => {
    const startCents = (r.account?.startingBalance ?? t.startingBalance) * 100;
    const a = r.account ? byAccount.get(r.account.id) : undefined;
    const balance = r.account?.balanceCents ?? startCents;
    const value = a?.open && r.account?.equityCents != null ? r.account.equityCents : balance;
    openTrades += a?.open ?? 0;
    const metrics = computeMetrics({
      startCents,
      valueCents: value,
      trades: a ? [...a.trades.values()] : [],
      openWorstCents: a?.openWorst,
      tradingDays: a?.days.size ?? 0,
      maxDrawdownBp: r.account?.maxDrawdownBp ?? 0,
      maxDailyDrawdownBp: r.account?.maxDailyDrawdownBp ?? 0,
      maxTrailingDrawdownBp: r.account?.maxTrailingDrawdownBp ?? r.account?.maxDrawdownBp ?? 0,
      flagged: flagged.has(r.entry.userId),
    });
    return { r, metrics, open: a?.open ?? 0 };
  });

  const ranked = rankEntries(
    measured.filter((m) => m.r.entry.status === "active" && !lostAccount(m.r.account)).map((m) => ({ entry: { id: m.r.entry.id }, metrics: m.metrics })),
    rules,
  );
  const rankOf = new Map(ranked.map((s) => [s.entry.id, s]));
  const pools = poolsOf(t, feesCents);
  const allocation = allocatePrizes(ranked, rules, pools);

  const out: StandingRow[] = measured.map(({ r, metrics, open }) => {
    const s = rankOf.get(r.entry.id);
    return {
      entryId: r.entry.id,
      userId: r.entry.userId,
      name: r.name,
      email: r.email,
      accountId: r.account?.id ?? null,
      login: r.account?.login ?? null,
      status: r.entry.status,
      disqualifiedReason: r.entry.disqualifiedReason,
      rank: s?.rank ?? null,
      metrics,
      jackpotOk: s?.jackpotOk ?? false,
      secondaryOk: s?.secondaryOk ?? false,
      openTrades: open,
      bonus: Boolean(r.entry.bonusOrderId),
      attempt: r.entry.retriesUsed + 1,
      lost: r.entry.status === "active" && lostAccount(r.account),
    };
  });
  out.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
  return { rows: out, feesCents, pools, allocation, openTrades };
}

const lostAccount = (a: { status: string } | null) => a?.status === "failed";


export type TournamentResults = {
  computedAt: number;
  feesCents: number;
  pools: Pools;
  allocation: Allocation;
  rows: (Omit<StandingRow, "email"> & { metrics: Metrics })[];
};

const encode = (r: TournamentResults) => JSON.stringify(r, (_k, v) => (v === Infinity ? "Infinity" : v));
export function parseResults(text: string | null): TournamentResults | null {
  if (!text) return null;
  try {
    return JSON.parse(text, (_k, v) => (v === "Infinity" ? Infinity : v)) as TournamentResults;
  } catch {
    return null;
  }
}

export async function finalizeTournament(ex: Executor, id: string, adminId: string, now = new Date()) {
  const t = await mustGet(ex, id);
  if (t.status !== "open" && t.status !== "finalized") throw new DomainError("این تورنومنت قابل محاسبه نیست.");
  if (now < t.endsAt) throw new DomainError(`تورنومنت تا ${faDateTime(t.endsAt)} ادامه دارد؛ نتایج بعد از پایان محاسبه می‌شود.`);
  const accounts = (
    await ex.select({ id: tournamentEntries.accountId }).from(tournamentEntries).where(and(eq(tournamentEntries.tournamentId, id), isNotNull(tournamentEntries.accountId)))
  ).map((r) => r.id!);
  if (accounts.length) {
    const [open] = await ex
      .select({ n: sql<number>`count(*)` })
      .from(positions)
      .where(and(inArray(positions.accountId, accounts), eq(positions.status, "open")));
    const [pending] = await ex
      .select({ n: sql<number>`count(*)` })
      .from(tradeOrders)
      .where(and(inArray(tradeOrders.accountId, accounts), eq(tradeOrders.status, "pending")));
    if (Number(open?.n ?? 0) + Number(pending?.n ?? 0) > 0) {
      throw new DomainError("هنوز معامله یا سفارش باز در حساب‌های تورنومنت هست؛ پلتفرم آن‌ها را با پایان تورنومنت می‌بندد. چند لحظه بعد دوباره امتحان کنید.");
    }
  }
  const s = await computeStandings(ex, t);
  const results: TournamentResults = {
    computedAt: +now,
    feesCents: s.feesCents,
    pools: s.pools,
    allocation: s.allocation,
    rows: s.rows.map(({ email: _e, ...row }) => row),
  };
  await ex.update(tournaments).set({ status: "finalized", results: encode(results), finalizedAt: now, updatedAt: now }).where(eq(tournaments.id, id));
  await logActivity(ex, {
    actorId: adminId,
    action: "tournament.finalized",
    entityType: "tournament",
    entityId: id,
    summary: `نتایج تورنومنت «${t.name}» محاسبه شد: ${money(s.allocation.paidCents)} جایزه، ${money(s.allocation.rolloverJackpotCents + s.allocation.rolloverSecondaryCents)} انتقال به دوره بعد`,
  });
  return results;
}

export async function publishResults(ex: Executor, id: string, adminId: string, now = new Date()) {
  const t = await mustGet(ex, id);
  if (t.status !== "finalized") throw new DomainError("ابتدا نتایج را محاسبه کنید.");
  const results = parseResults(t.results);
  if (!results) throw new DomainError("نتایج محاسبه‌شده پیدا نشد؛ دوباره محاسبه کنید.");
  await ex.transaction(async (tx) => {
    for (const row of results.rows) {
      const awards = results.allocation.awards.filter((a) => a.entryId === row.entryId);
      const prize = awards.reduce((a, w) => a + w.prizeCents, 0);
      const perk = awards.map((a) => a.perk).filter(Boolean).join("، ") || null;
      await tx
        .update(tournamentEntries)
        .set({ rank: row.rank, prizeCents: prize, perk, payoutStatus: prize > 0 ? "pending" : "none" })
        .where(eq(tournamentEntries.id, row.entryId));
    }
    const accountIds = results.rows.map((r) => r.accountId).filter((x): x is string => Boolean(x));
    if (accountIds.length) {
      await tx
        .update(tradingAccounts)
        .set({ status: "closed", statusNote: `پایان تورنومنت «${t.name}»` })
        .where(and(inArray(tradingAccounts.id, accountIds), eq(tradingAccounts.status, "active")));
    }
    await tx.update(tournaments).set({ status: "published", publishedAt: now, updatedAt: now }).where(eq(tournaments.id, id));
    await logActivity(tx, { actorId: adminId, action: "tournament.published", entityType: "tournament", entityId: id, summary: `نتایج تورنومنت «${t.name}» اعلام شد` });
  });
}


const DISQUALIFIED_NOTE = "رد صلاحیت در تورنومنت";

export async function disqualifyEntry(ex: Executor, input: { entryId: string; reason: string; adminId: string }) {
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 3) throw new DomainError("دلیل رد صلاحیت را بنویسید.");
  const [row] = await ex
    .select({ entry: tournamentEntries, t: tournaments, name: users.name })
    .from(tournamentEntries)
    .innerJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .innerJoin(users, eq(users.id, tournamentEntries.userId))
    .where(eq(tournamentEntries.id, input.entryId))
    .limit(1);
  if (!row) throw new DomainError("شرکت‌کننده پیدا نشد.");
  if (row.t.status !== "open" && row.t.status !== "finalized") throw new DomainError("پس از اعلام نتایج، وضعیت شرکت‌کننده‌ها تغییر نمی‌کند.");
  if (row.entry.status !== "active") throw new DomainError("این شرکت‌کننده فعال نیست.");
  await ex.update(tournamentEntries).set({ status: "disqualified", disqualifiedReason: reason, disqualifiedBy: input.adminId }).where(eq(tournamentEntries.id, input.entryId));
  if (row.entry.accountId) {
    await ex
      .update(tradingAccounts)
      .set({ status: "failed", statusNote: `${DISQUALIFIED_NOTE}: ${reason}`, failedAt: new Date() })
      .where(and(eq(tradingAccounts.id, row.entry.accountId), eq(tradingAccounts.status, "active")));
  }
  await logActivity(ex, {
    actorId: input.adminId,
    action: "tournament.disqualified",
    entityType: "tournament",
    entityId: row.t.id,
    summary: `${row.name} از تورنومنت «${row.t.name}» رد صلاحیت شد: ${reason}`,
  });
}

export async function reinstateEntry(ex: Executor, input: { entryId: string; adminId: string }) {
  const [row] = await ex
    .select({ entry: tournamentEntries, t: tournaments, name: users.name })
    .from(tournamentEntries)
    .innerJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .innerJoin(users, eq(users.id, tournamentEntries.userId))
    .where(eq(tournamentEntries.id, input.entryId))
    .limit(1);
  if (!row) throw new DomainError("شرکت‌کننده پیدا نشد.");
  if (row.t.status !== "open" && row.t.status !== "finalized") throw new DomainError("پس از اعلام نتایج، وضعیت شرکت‌کننده‌ها تغییر نمی‌کند.");
  if (row.entry.status !== "disqualified") throw new DomainError("این شرکت‌کننده رد صلاحیت نشده است.");
  await ex.update(tournamentEntries).set({ status: "active", disqualifiedReason: null, disqualifiedBy: null }).where(eq(tournamentEntries.id, input.entryId));
  if (row.entry.accountId) {
    await ex
      .update(tradingAccounts)
      .set({ status: "active", statusNote: null, failedAt: null })
      .where(and(eq(tradingAccounts.id, row.entry.accountId), eq(tradingAccounts.status, "failed"), like(tradingAccounts.statusNote, `${DISQUALIFIED_NOTE}%`)));
  }
  await logActivity(ex, {
    actorId: input.adminId,
    action: "tournament.reinstated",
    entityType: "tournament",
    entityId: row.t.id,
    summary: `${row.name} دوباره به تورنومنت «${row.t.name}» برگشت`,
  });
}


export async function setPrizeWallet(ex: Executor, input: { userId: string; entryId: string; method: string; address: string }) {
  const [entry] = await ex.select().from(tournamentEntries).where(eq(tournamentEntries.id, input.entryId)).limit(1);
  if (!entry || entry.userId !== input.userId) throw new DomainError("شرکت‌کننده پیدا نشد.");
  if (entry.payoutStatus !== "pending") throw new DomainError(entry.payoutStatus === "paid" ? "این جایزه پرداخت شده است." : "جایزه نقدی برای این ثبت‌نام نیست.");
  const method = PAYOUT_METHODS.find((m) => m.id === input.method);
  if (!method) throw new DomainError("شبکه کیف پول را انتخاب کنید.");
  const address = input.address.trim();
  if (!method.pattern.test(address)) throw new DomainError(`${method.addressLabel} معتبر نیست.`);
  await ex.update(tournamentEntries).set({ payoutMethod: method.id, payoutAddress: address }).where(eq(tournamentEntries.id, entry.id));
}

export async function markPrizePaid(ex: Executor, input: { entryId: string; reference: string; adminId: string }) {
  const [row] = await ex
    .select({ entry: tournamentEntries, t: tournaments, name: users.name })
    .from(tournamentEntries)
    .innerJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .innerJoin(users, eq(users.id, tournamentEntries.userId))
    .where(eq(tournamentEntries.id, input.entryId))
    .limit(1);
  if (!row) throw new DomainError("شرکت‌کننده پیدا نشد.");
  if (row.entry.payoutStatus !== "pending") throw new DomainError("این جایزه در انتظار پرداخت نیست.");
  const reference = input.reference.trim().slice(0, 200);
  if (!reference) throw new DomainError("شناسه تراکنش (TxID) را وارد کنید.");
  await ex.update(tournamentEntries).set({ payoutStatus: "paid", payoutRef: reference, paidAt: new Date() }).where(eq(tournamentEntries.id, input.entryId));
  await logActivity(ex, {
    actorId: input.adminId,
    action: "tournament.prize_paid",
    entityType: "tournament",
    entityId: row.t.id,
    summary: `جایزه ${money(row.entry.prizeCents ?? 0)} تورنومنت «${row.t.name}» به ${row.name} پرداخت شد`,
  });
}

export async function myEntry(ex: Executor, userId: string, tournamentId: string) {
  const [row] = await ex
    .select({ entry: tournamentEntries, account: tradingAccounts })
    .from(tournamentEntries)
    .leftJoin(tradingAccounts, eq(tradingAccounts.id, tournamentEntries.accountId))
    .where(and(eq(tournamentEntries.userId, userId), eq(tournamentEntries.tournamentId, tournamentId), ne(tournamentEntries.status, "pending")))
    .limit(1);
  return row ?? null;
}

export async function myTournamentIds(ex: Executor, userId: string) {
  const rows = await ex
    .select({ id: tournamentEntries.tournamentId })
    .from(tournamentEntries)
    .where(and(eq(tournamentEntries.userId, userId), ne(tournamentEntries.status, "pending")));
  return new Set(rows.map((r) => r.id));
}

export { checkCriteria, publicName, parseRules };
export type { Criteria };
