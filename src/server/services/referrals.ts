import { randomInt } from "node:crypto";
import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, notInArray } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { loginEvents, orders, plans, referralRewards, siteSettings, tradingAccounts, users, type ReferralReward, type TradingAccount } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { snapshotFromPlan } from "@/lib/rules";
import { sizeLabel } from "@/lib/format";
import { JALALI_MONTHS, toGregorian, toJalali } from "@/lib/jalali";
import { publicName } from "@/lib/tournament";
import { logActivity } from "./activity";
import { deliverAutomatically } from "./accounts";
import { getSiteSettings } from "./site-settings";
import { getRuleSet } from "./site-rules";
import { TOURNAMENT_PLAN_ID } from "./tournament-accounts";


const KEY = "referral";
export const REFERRAL_PAYMENT = "referral_bonus";
const NOT_A_PURCHASE = [REFERRAL_PAYMENT, "tournament_bonus"];

export type ReferralSettings = {
  threshold: number;
  thresholdPlanId: string | null;
  prizePlanIds: [string | null, string | null, string | null];
};

const DEFAULT_SIZES = { threshold: 2_000, prizes: [25_000, 10_000, 5_000] };

export async function getReferralSettings(ex: Executor): Promise<ReferralSettings> {
  const [row] = await ex.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, KEY));
  const saved = row ? (JSON.parse(row.value) as Partial<ReferralSettings>) : {};
  const active = await ex
    .select({ id: plans.id, size: plans.accountSize })
    .from(plans)
    .where(and(eq(plans.isActive, true), eq(plans.kind, "challenge"), ne(plans.id, TOURNAMENT_PLAN_ID)));
  const bySize = (size: number) => active.find((p) => p.size === size)?.id ?? null;
  return {
    threshold: saved.threshold ?? 3,
    thresholdPlanId: saved.thresholdPlanId !== undefined ? saved.thresholdPlanId : bySize(DEFAULT_SIZES.threshold),
    prizePlanIds: (saved.prizePlanIds ?? DEFAULT_SIZES.prizes.map(bySize)) as ReferralSettings["prizePlanIds"],
  };
}

export async function saveReferralSettings(ex: Executor, adminId: string, input: ReferralSettings) {
  const threshold = Math.round(Number(input.threshold));
  if (!Number.isFinite(threshold) || threshold < 1 || threshold > 100) throw new DomainError("تعداد دعوت لازم برای جایزه باید بین ۱ تا ۱۰۰ باشد.");
  const ids = [input.thresholdPlanId, ...input.prizePlanIds].filter((x): x is string => Boolean(x));
  if (ids.length) {
    const found = await ex.select({ id: plans.id }).from(plans).where(inArray(plans.id, ids));
    if (found.length !== new Set(ids).size) throw new DomainError("یکی از چالش‌های انتخاب‌شده پیدا نشد.");
  }
  const value = JSON.stringify({ threshold, thresholdPlanId: input.thresholdPlanId || null, prizePlanIds: input.prizePlanIds.map((x) => x || null) });
  const now = new Date();
  await ex
    .insert(siteSettings)
    .values({ key: KEY, value, updatedBy: adminId, updatedAt: now })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedBy: adminId, updatedAt: now } });
  await logActivity(ex, { actorId: adminId, action: "referral.settings", entityType: "site_settings", entityId: KEY, summary: `تنظیمات دعوت دوستان: جایزه با ${threshold} دعوت موفق` });
}


const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function ensureReferralCode(ex: Executor, userId: string): Promise<string> {
  const [me] = await ex.select({ code: users.referralCode }).from(users).where(eq(users.id, userId));
  if (!me) throw new DomainError("کاربر پیدا نشد.");
  if (me.code) return me.code;
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const [taken] = await ex.select({ id: users.id }).from(users).where(eq(users.referralCode, code));
    if (taken) continue;
    await ex.update(users).set({ referralCode: code }).where(and(eq(users.id, userId), isNull(users.referralCode)));
    const [after] = await ex.select({ code: users.referralCode }).from(users).where(eq(users.id, userId));
    return after.code!;
  }
  throw new DomainError("ساخت کد دعوت ممکن نشد؛ دوباره امتحان کنید.");
}

export const normalizeCode = (raw: string | null | undefined) => (raw ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);

export async function referrerByCode(ex: Executor, raw: string | null | undefined) {
  const code = normalizeCode(raw);
  if (!code) return null;
  const [r] = await ex.select({ id: users.id, name: users.name, bannedAt: users.bannedAt }).from(users).where(eq(users.referralCode, code));
  return r && !r.bannedAt ? { id: r.id, name: r.name, publicName: publicName(r.name), code } : null;
}

export async function attachReferrer(ex: Executor, newUserId: string, rawCode: string | null | undefined) {
  const referrer = await referrerByCode(ex, rawCode);
  if (!referrer || referrer.id === newUserId) return false;
  const [set] = await ex
    .update(users)
    .set({ referredBy: referrer.id })
    .where(and(eq(users.id, newUserId), isNull(users.referredBy)))
    .returning({ id: users.id });
  if (!set) return false;
  await logActivity(ex, { actorId: newUserId, action: "referral.signup", entityType: "user", entityId: newUserId, summary: `ثبت‌نام با لینک دعوت ${referrer.name} (${referrer.code})` });
  return true;
}


export type InvitationStatus = "counted" | "pending" | "voided" | "same_device" | "banned";

export type Invitation = {
  userId: string;
  referrerId: string;
  name: string;
  email: string;
  joinedAt: Date;
  successAt: Date | null;
  status: InvitationStatus;
  voidReason: string | null;
};

async function devicesOf(ex: Executor, userIds: string[]) {
  const out = new Map<string, Set<string>>();
  if (!userIds.length) return out;
  const rows = await ex
    .select({ userId: loginEvents.userId, deviceId: loginEvents.deviceId, fingerprint: loginEvents.fingerprint, hardwareId: loginEvents.hardwareId })
    .from(loginEvents)
    .where(inArray(loginEvents.userId, userIds));
  for (const r of rows) {
    const set = out.get(r.userId) ?? new Set<string>();
    if (r.deviceId) set.add(`d:${r.deviceId}`);
    if (r.fingerprint) set.add(`f:${r.fingerprint}`);
    if (r.hardwareId) set.add(`h:${r.hardwareId}`);
    out.set(r.userId, set);
  }
  return out;
}

const shares = (a: Set<string> | undefined, b: Set<string> | undefined) => Boolean(a && b && [...a].some((x) => b.has(x)));

export async function invitations(ex: Executor, filter: { referrerId?: string } = {}): Promise<Invitation[]> {
  const friends = await ex
    .select({
      userId: users.id,
      referrerId: users.referredBy,
      name: users.name,
      email: users.email,
      joinedAt: users.createdAt,
      bannedAt: users.bannedAt,
      voidedAt: users.referralVoidedAt,
      voidReason: users.referralVoidReason,
    })
    .from(users)
    .where(filter.referrerId ? eq(users.referredBy, filter.referrerId) : isNotNull(users.referredBy));
  if (!friends.length) return [];
  const ids = friends.map((f) => f.userId);
  const referrerIds = [...new Set(friends.map((f) => f.referrerId!))];
  const paid = await ex
    .select({ userId: orders.userId, paidAt: orders.paidAt, createdAt: orders.createdAt })
    .from(orders)
    .where(
      and(
        inArray(orders.userId, ids),
        eq(orders.status, "paid"),
        gt(orders.amountCents, 0),
        ne(orders.planId, TOURNAMENT_PLAN_ID),
        notInArray(orders.planId, ex.select({ id: plans.id }).from(plans).where(eq(plans.kind, "target"))),
        notInArray(orders.paymentMethod, NOT_A_PURCHASE),
      ),
    );
  const first = new Map<string, Date>();
  for (const o of paid) {
    const at = o.paidAt ?? o.createdAt;
    const was = first.get(o.userId);
    if (!was || at < was) first.set(o.userId, at);
  }
  const banned = new Set((await ex.select({ id: users.id }).from(users).where(and(inArray(users.id, referrerIds), isNotNull(users.bannedAt)))).map((r) => r.id));
  const devices = await devicesOf(ex, [...ids, ...referrerIds]);
  return friends.map((f) => {
    const successAt = first.get(f.userId) ?? null;
    let status: InvitationStatus = successAt ? "counted" : "pending";
    if (f.bannedAt || banned.has(f.referrerId!)) status = "banned";
    else if (f.voidedAt) status = "voided";
    else if (shares(devices.get(f.userId), devices.get(f.referrerId!))) status = "same_device";
    return { userId: f.userId, referrerId: f.referrerId!, name: f.name, email: f.email, joinedAt: f.joinedAt, successAt, status, voidReason: f.voidReason };
  });
}


async function giveChallenge(ex: Executor, userId: string, planId: string, ref: string, now: Date) {
  const [plan] = await ex.select().from(plans).where(eq(plans.id, planId)).limit(1);
  if (!plan) throw new DomainError("چالش جایزه پیدا نشد؛ در تنظیمات دعوت دوستان چالش دیگری انتخاب کنید.");
  const rules = await getRuleSet(ex);
  const [order] = await ex
    .insert(orders)
    .values({
      userId,
      planId: plan.id,
      amountCents: 0,
      listPriceCents: plan.priceCents,
      status: "paid",
      paymentMethod: REFERRAL_PAYMENT,
      paymentRef: ref,
      termsVersion: rules.version,
      termsAcceptedAt: now,
      rulesSnapshot: JSON.stringify(snapshotFromPlan(plan)),
      paidAt: now,
    })
    .returning();
  const [phase1] = await ex
    .insert(tradingAccounts)
    .values({ userId, orderId: order.id, planId: plan.id, phase: "phase1", status: "awaiting_credentials", platform: plan.platform, startingBalance: plan.accountSize })
    .returning();
  const account: TradingAccount = (await getSiteSettings(ex)).delivery.autoPhase1 ? await deliverAutomatically(ex, phase1.id) : phase1;
  return { order, account, plan };
}

export async function settleThreshold(ex: Executor, userId: string, now = new Date()): Promise<ReferralReward | null> {
  const settings = await getReferralSettings(ex);
  if (!settings.thresholdPlanId) return null;
  const [had] = await ex.select().from(referralRewards).where(and(eq(referralRewards.kind, "threshold"), eq(referralRewards.userId, userId)));
  if (had) return null;
  const [me] = await ex.select({ bannedAt: users.bannedAt, name: users.name }).from(users).where(eq(users.id, userId));
  if (!me || me.bannedAt) return null;
  const counted = (await invitations(ex, { referrerId: userId })).filter((i) => i.status === "counted").length;
  if (counted < settings.threshold) return null;
  return ex.transaction(async (tx) => {
    const { order, plan } = await giveChallenge(tx, userId, settings.thresholdPlanId!, `RF-${userId.slice(0, 6).toUpperCase()}`, now);
    const [reward] = await tx
      .insert(referralRewards)
      .values({ userId, kind: "threshold", period: "all", invites: counted, planId: plan.id, orderId: order.id, createdAt: now })
      .onConflictDoNothing()
      .returning();
    if (!reward) throw new DomainError("این جایزه قبلاً داده شده است.");
    await logActivity(tx, { actorId: null, action: "referral.threshold", entityType: "user", entityId: userId, summary: `جایزه دعوت دوستان: ${counted} دعوت موفق، حساب چالش ${sizeLabel(plan.accountSize)} برای ${me.name}` });
    return reward;
  });
}

export async function afterPurchase(ex: Executor, buyerId: string, now = new Date()) {
  try {
    const [buyer] = await ex.select({ referredBy: users.referredBy }).from(users).where(eq(users.id, buyerId));
    if (buyer?.referredBy) await settleThreshold(ex, buyer.referredBy, now);
  } catch (e) {
    console.error("[referral] could not settle the inviter's reward", e);
  }
}


const TEHRAN_MS = 3.5 * 3_600_000;

export function periodOf(d: Date): string {
  const t = new Date(+d + TEHRAN_MS);
  const [jy, jm] = toJalali(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  return `${jy}-${String(jm).padStart(2, "0")}`;
}

export function periodRange(period: string): [Date, Date] {
  const [jy, jm] = period.split("-").map(Number);
  const start = (y: number, m: number) => {
    const [gy, gm, gd] = toGregorian(y, m, 1);
    return new Date(Date.UTC(gy, gm - 1, gd) - TEHRAN_MS);
  };
  return [start(jy, jm), jm === 12 ? start(jy + 1, 1) : start(jy, jm + 1)];
}

export const periodLabel = (period: string) => {
  const [jy, jm] = period.split("-").map(Number);
  return `${JALALI_MONTHS[jm - 1]} ${jy.toLocaleString("fa-IR", { useGrouping: false })}`;
};

export const previousPeriod = (period: string) => {
  const [jy, jm] = period.split("-").map(Number);
  return jm === 1 ? `${jy - 1}-12` : `${jy}-${String(jm - 1).padStart(2, "0")}`;
};

export type RankRow = { userId: string; name: string; email: string; publicName: string; invites: number; reachedAt: Date; rank: number };

export async function partnerIds(ex: Executor): Promise<Set<string>> {
  const rows = await ex.select({ id: users.id }).from(users).where(isNotNull(users.referralPartnerAt));
  return new Set(rows.map((r) => r.id));
}

export async function monthlyRanking(ex: Executor, period: string, all?: Invitation[]): Promise<RankRow[]> {
  const [a, b] = periodRange(period);
  const list = (all ?? (await invitations(ex))).filter((i) => i.status === "counted" && i.successAt && i.successAt >= a && i.successAt < b);
  const by = new Map<string, Date[]>();
  for (const i of list) by.set(i.referrerId, [...(by.get(i.referrerId) ?? []), i.successAt!]);
  if (!by.size) return [];
  const who = await ex
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(and(inArray(users.id, [...by.keys()]), isNull(users.referralPartnerAt)));
  return who
    .map((u) => {
      const times = by.get(u.id)!.sort((x, y) => +x - +y);
      return { userId: u.id, name: u.name, email: u.email, publicName: publicName(u.name), invites: times.length, reachedAt: times[times.length - 1], rank: 0 };
    })
    .sort((x, y) => y.invites - x.invites || +x.reachedAt - +y.reachedAt)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export async function issueMonthlyPrizes(ex: Executor, period: string, adminId: string, now = new Date()) {
  if (!/^\d{4}-\d{2}$/.test(period)) throw new DomainError("ماه نامعتبر است.");
  const [, end] = periodRange(period);
  if (now < end) throw new DomainError(`ماه ${periodLabel(period)} هنوز تمام نشده است.`);
  const [given] = await ex.select({ id: referralRewards.id }).from(referralRewards).where(and(eq(referralRewards.kind, "monthly"), eq(referralRewards.period, period))).limit(1);
  if (given) throw new DomainError(`جوایز ${periodLabel(period)} قبلاً صادر شده است.`);
  const settings = await getReferralSettings(ex);
  const top = (await monthlyRanking(ex, period)).slice(0, 3);
  if (!top.length) throw new DomainError(`در ${periodLabel(period)} دعوت موفقی ثبت نشده است.`);
  return ex.transaction(async (tx) => {
    const out: ReferralReward[] = [];
    for (const row of top) {
      const planId = settings.prizePlanIds[row.rank - 1];
      if (!planId) continue;
      const { order, plan } = await giveChallenge(tx, row.userId, planId, `RM-${period}-${row.rank}`, now);
      const [reward] = await tx
        .insert(referralRewards)
        .values({ userId: row.userId, kind: "monthly", period, rank: row.rank, invites: row.invites, planId: plan.id, orderId: order.id, createdBy: adminId, createdAt: now })
        .returning();
      out.push(reward);
      await logActivity(tx, {
        actorId: adminId,
        action: "referral.monthly",
        entityType: "user",
        entityId: row.userId,
        summary: `جایزه نفر ${row.rank} دعوت دوستان ${periodLabel(period)} (${row.invites} دعوت موفق): حساب چالش ${sizeLabel(plan.accountSize)} برای ${row.name}`,
      });
    }
    return out;
  });
}

export async function pendingPeriods(ex: Executor, now = new Date(), all?: Invitation[]) {
  const list = all ?? (await invitations(ex));
  const partners = await partnerIds(ex);
  const current = periodOf(now);
  const periods = [...new Set(list.filter((i) => i.status === "counted" && i.successAt && !partners.has(i.referrerId)).map((i) => periodOf(i.successAt!)))].filter((p) => p < current);
  if (!periods.length) return [];
  const done = new Set(
    (await ex.select({ period: referralRewards.period }).from(referralRewards).where(and(eq(referralRewards.kind, "monthly"), inArray(referralRewards.period, periods)))).map((r) => r.period),
  );
  return periods.filter((p) => !done.has(p)).sort().reverse().slice(0, 6);
}


export async function voidReferral(ex: Executor, input: { userId: string; reason: string; adminId: string }) {
  const reason = input.reason.trim();
  if (reason.length < 3) throw new DomainError("دلیل را بنویسید.");
  const [u] = await ex.update(users).set({ referralVoidedAt: new Date(), referralVoidReason: reason }).where(and(eq(users.id, input.userId), isNotNull(users.referredBy))).returning({ name: users.name });
  if (!u) throw new DomainError("این کاربر با لینک دعوت ثبت‌نام نکرده است.");
  await logActivity(ex, { actorId: input.adminId, action: "referral.void", entityType: "user", entityId: input.userId, summary: `دعوت ${u.name} حساب نمی‌شود: ${reason}` });
}

export async function restoreReferral(ex: Executor, input: { userId: string; adminId: string }) {
  const [u] = await ex.update(users).set({ referralVoidedAt: null, referralVoidReason: null }).where(eq(users.id, input.userId)).returning({ name: users.name, referredBy: users.referredBy });
  if (!u) throw new DomainError("کاربر پیدا نشد.");
  await logActivity(ex, { actorId: input.adminId, action: "referral.restore", entityType: "user", entityId: input.userId, summary: `دعوت ${u.name} دوباره حساب می‌شود` });
  if (u.referredBy) await settleThreshold(ex, u.referredBy);
}

export async function addReferralPartner(ex: Executor, input: { who: string; note: string; adminId: string }) {
  const who = input.who.trim();
  if (!who) throw new DomainError("ایمیل یا کد دعوت کاربر را بنویسید.");
  const note = input.note.trim().slice(0, 200) || null;
  const [u] = who.includes("@")
    ? await ex.select({ id: users.id, name: users.name, partnerAt: users.referralPartnerAt }).from(users).where(eq(users.email, who.toLowerCase()))
    : await ex.select({ id: users.id, name: users.name, partnerAt: users.referralPartnerAt }).from(users).where(eq(users.referralCode, normalizeCode(who)));
  if (!u) throw new DomainError("کاربری با این ایمیل یا کد دعوت پیدا نشد.");
  if (u.partnerAt) throw new DomainError(`${u.name} از قبل همکار است و در مسابقه ماهانه نیست.`);
  await setPartner(ex, { userId: u.id, note, adminId: input.adminId });
  return u.name;
}

export async function setPartner(ex: Executor, input: { userId: string; note: string | null; adminId: string }) {
  const [u] = await ex
    .update(users)
    .set({ referralPartnerAt: new Date(), referralPartnerNote: input.note })
    .where(and(eq(users.id, input.userId), isNull(users.referralPartnerAt)))
    .returning({ name: users.name });
  if (!u) throw new DomainError("کاربر پیدا نشد یا از قبل همکار است.");
  await logActivity(ex, {
    actorId: input.adminId,
    action: "referral.partner",
    entityType: "user",
    entityId: input.userId,
    summary: `${u.name} همکار شد و از مسابقه ماهانه دعوت دوستان خارج شد${input.note ? ` (${input.note})` : ""}`,
  });
}

export async function removeReferralPartner(ex: Executor, input: { userId: string; adminId: string }) {
  const [u] = await ex
    .update(users)
    .set({ referralPartnerAt: null, referralPartnerNote: null })
    .where(and(eq(users.id, input.userId), isNotNull(users.referralPartnerAt)))
    .returning({ name: users.name });
  if (!u) throw new DomainError("این کاربر همکار نیست.");
  await logActivity(ex, { actorId: input.adminId, action: "referral.partner_removed", entityType: "user", entityId: input.userId, summary: `${u.name} دوباره در مسابقه ماهانه دعوت دوستان است` });
}


export async function myReferrals(ex: Executor, userId: string, now = new Date()) {
  const code = await ensureReferralCode(ex, userId);
  const [me] = await ex.select({ partnerAt: users.referralPartnerAt }).from(users).where(eq(users.id, userId));
  await settleThreshold(ex, userId, now);
  const settings = await getReferralSettings(ex);
  const all = await invitations(ex);
  const mine = all.filter((i) => i.referrerId === userId).sort((a, b) => +b.joinedAt - +a.joinedAt);
  const period = periodOf(now);
  const ranking = await monthlyRanking(ex, period, all);
  const rewards = await ex
    .select({ reward: referralRewards, accountId: tradingAccounts.id, size: plans.accountSize })
    .from(referralRewards)
    .innerJoin(plans, eq(plans.id, referralRewards.planId))
    .leftJoin(tradingAccounts, eq(tradingAccounts.orderId, referralRewards.orderId))
    .where(eq(referralRewards.userId, userId))
    .orderBy(desc(referralRewards.createdAt));
  const last = previousPeriod(period);
  const lastWinners = await ex
    .select({ rank: referralRewards.rank, invites: referralRewards.invites, name: users.name, size: plans.accountSize })
    .from(referralRewards)
    .innerJoin(users, eq(users.id, referralRewards.userId))
    .innerJoin(plans, eq(plans.id, referralRewards.planId))
    .where(and(eq(referralRewards.kind, "monthly"), eq(referralRewards.period, last)))
    .orderBy(referralRewards.rank);
  const sizes = await ex.select({ id: plans.id, size: plans.accountSize }).from(plans);
  const sizeOf = (id: string | null) => (id ? (sizes.find((p) => p.id === id)?.size ?? null) : null);
  return {
    code,
    partner: Boolean(me?.partnerAt),
    counted: mine.filter((i) => i.status === "counted").length,
    threshold: settings.threshold,
    thresholdSize: sizeOf(settings.thresholdPlanId),
    prizeSizes: settings.prizePlanIds.map(sizeOf),
    thresholdReward: rewards.find((r) => r.reward.kind === "threshold") ?? null,
    monthlyRewards: rewards.filter((r) => r.reward.kind === "monthly"),
    invitations: mine,
    period,
    periodEnd: periodRange(period)[1],
    ranking: ranking.slice(0, 10).map(({ userId: id, publicName: n, invites, rank }) => ({ me: id === userId, name: n, invites, rank })),
    myRank: ranking.find((r) => r.userId === userId) ?? null,
    lastPeriod: last,
    lastWinners: lastWinners.map((w) => ({ rank: w.rank, invites: w.invites, name: publicName(w.name), size: w.size })),
  };
}

export async function referralAdmin(ex: Executor, now = new Date()) {
  const settings = await getReferralSettings(ex);
  const all = await invitations(ex);
  const period = periodOf(now);
  const pending = await pendingPeriods(ex, now, all);
  const rewards = await ex
    .select({ reward: referralRewards, name: users.name, email: users.email, size: plans.accountSize })
    .from(referralRewards)
    .innerJoin(users, eq(users.id, referralRewards.userId))
    .innerJoin(plans, eq(plans.id, referralRewards.planId))
    .orderBy(desc(referralRewards.createdAt))
    .limit(60);
  const referrers = await ex.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...new Set(all.map((i) => i.referrerId))].concat("")));
  const nameOf = new Map(referrers.map((r) => [r.id, r.name]));
  const [monthStart, monthEnd] = periodRange(period);
  const partnerRows = await ex
    .select({ id: users.id, name: users.name, email: users.email, code: users.referralCode, since: users.referralPartnerAt, note: users.referralPartnerNote })
    .from(users)
    .where(isNotNull(users.referralPartnerAt))
    .orderBy(desc(users.referralPartnerAt));
  const partners = partnerRows.map((p) => {
    const counted = all.filter((i) => i.referrerId === p.id && i.status === "counted");
    return {
      userId: p.id,
      name: p.name,
      email: p.email,
      code: p.code,
      note: p.note,
      since: p.since!,
      monthInvites: counted.filter((i) => i.successAt && i.successAt >= monthStart && i.successAt < monthEnd).length,
      totalInvites: counted.length,
    };
  });
  return {
    settings,
    period,
    ranking: (await monthlyRanking(ex, period, all)).slice(0, 20),
    pending: await Promise.all(pending.map(async (p) => ({ period: p, ranking: (await monthlyRanking(ex, p, all)).slice(0, 5) }))),
    rewards,
    partners,
    invitations: all
      .sort((a, b) => +b.joinedAt - +a.joinedAt)
      .slice(0, 150)
      .map((i) => ({ ...i, referrerName: nameOf.get(i.referrerId) ?? "—" })),
    totals: {
      signups: all.length,
      counted: all.filter((i) => i.status === "counted").length,
      flagged: all.filter((i) => i.status === "same_device").length,
    },
  };
}
