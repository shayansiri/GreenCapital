import { randomBytes, randomInt } from "node:crypto";
import { and, count, eq, isNotNull, ne } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { orders, plans, tournamentEntries, tournaments, tradingAccounts, users, type Tournament, type TournamentEntry, type TradingAccount } from "@/server/db/schema";
import { encryptSecret } from "@/server/crypto";
import { PLATFORM } from "@/config/business";
import { DomainError } from "@/lib/errors";
import { snapshotFromPlan, type RulesSnapshot } from "@/lib/rules";
import { faNum, sizeLabel } from "@/lib/format";
import { parseRules } from "@/lib/tournament";
import { logActivity } from "./activity";
import { assertJackpotOpen } from "./jackpot-visibility";
import { deliverAutomatically } from "./accounts";
import { getSiteSettings } from "./site-settings";
import { getRuleSet } from "./site-rules";

export const TOURNAMENT_PLAN_ID = "tournament-plan";

export async function ensureTournamentPlan(ex: Executor) {
  await ex
    .insert(plans)
    .values({
      id: TOURNAMENT_PLAN_ID,
      name: "ورودی تورنومنت",
      accountSize: 10_000,
      priceCents: 0,
      phase1Target: 0,
      phase2Target: 0,
      maxDailyLoss: 100,
      maxTotalLoss: 100,
      minTradingDays: 0,
      leverage: "1:100",
      profitSplit: 0,
      platform: PLATFORM.name,
      isActive: false,
      sortOrder: 9998,
    })
    .onConflictDoNothing();
}

export function tournamentRulesSnapshot(t: { name: string; startingBalance: number; leverage: string; rules: string | null }): RulesSnapshot {
  const { lossLimits } = parseRules(t.rules);
  return {
    planName: t.name,
    accountSize: t.startingBalance,
    phase1Target: 0,
    phase2Target: 0,
    maxDailyLoss: lossLimits.dailyPct ?? 100,
    maxTotalLoss: lossLimits.totalPct ?? 100,
    minTradingDays: 0,
    leverage: t.leverage,
    profitSplit: 0,
    platform: PLATFORM.name,
  };
}

async function newTournamentLogin(ex: Executor): Promise<string> {
  for (;;) {
    const login = `T${randomInt(1_000_000, 10_000_000)}`;
    const [taken] = await ex.select({ id: tradingAccounts.id }).from(tradingAccounts).where(eq(tradingAccounts.login, login)).limit(1);
    if (!taken) return login;
  }
}

export async function openTournamentAccount(ex: Executor, entry: TournamentEntry, now = new Date()): Promise<TradingAccount> {
  if (entry.accountId) {
    const [existing] = await ex.select().from(tradingAccounts).where(eq(tradingAccounts.id, entry.accountId)).limit(1);
    if (existing) return existing;
  }
  const [t] = await ex.select().from(tournaments).where(eq(tournaments.id, entry.tournamentId)).limit(1);
  if (!t) throw new DomainError("تورنومنت پیدا نشد.");
  const account = await newTournamentAccount(ex, t, entry, now);
  await ex.update(tournamentEntries).set({ accountId: account.id, status: "active" }).where(eq(tournamentEntries.id, entry.id));
  const [u] = await ex.select({ name: users.name }).from(users).where(eq(users.id, entry.userId));
  await logActivity(ex, {
    actorId: entry.userId,
    action: "tournament.joined",
    entityType: "tournament",
    entityId: t.id,
    summary: `${u?.name ?? "معامله‌گر"} در تورنومنت «${t.name}» ثبت‌نام کرد (حساب ${account.login})`,
  });
  await grantEarlyBonus(ex, { ...entry, accountId: account.id, status: "active" }, t, now);
  return account;
}

async function newTournamentAccount(ex: Executor, t: Tournament, entry: Pick<TournamentEntry, "userId" | "orderId">, now: Date): Promise<TradingAccount> {
  const [account] = await ex
    .insert(tradingAccounts)
    .values({
      userId: entry.userId,
      orderId: entry.orderId,
      planId: TOURNAMENT_PLAN_ID,
      phase: "tournament",
      status: "active",
      login: await newTournamentLogin(ex),
      passwordEnc: encryptSecret(randomBytes(9).toString("base64url")),
      server: PLATFORM.server,
      platform: PLATFORM.name,
      startingBalance: t.startingBalance,
      balanceCents: t.startingBalance * 100,
      balanceUpdatedAt: now,
      credentialsAssignedAt: now,
      maxDrawdownBp: 0,
      maxDailyDrawdownBp: 0,
      peakEquityCents: t.startingBalance * 100,
      maxTrailingDrawdownBp: 0,
    })
    .returning();
  return account;
}

export function retryState(
  t: Pick<Tournament, "status" | "startsAt" | "endsAt" | "rules">,
  entry: Pick<TournamentEntry, "status" | "retriesUsed">,
  account: Pick<TradingAccount, "status"> | null,
  now = new Date(),
): { allowed: boolean; left: number; reason?: string } {
  const { retries } = parseRules(t.rules);
  const left = Math.max(0, retries - entry.retriesUsed);
  if (entry.status !== "active") return { allowed: false, left, reason: "شرکت‌کننده رد صلاحیت شده است." };
  if (account?.status !== "failed") return { allowed: false, left, reason: "تلاش مجدد فقط پس از از دست دادن حساب تورنومنت ممکن است." };
  if (!retries) return { allowed: false, left, reason: "این تورنومنت تلاش مجدد ندارد." };
  if (!left) return { allowed: false, left, reason: `فرصت‌های تلاش مجدد شما (${faNum(retries)} بار) تمام شده است.` };
  if (t.status !== "open" || now < t.startsAt || now >= t.endsAt) return { allowed: false, left, reason: "تلاش مجدد فقط در زمان برگزاری تورنومنت ممکن است." };
  return { allowed: true, left };
}

export async function retryTournament(ex: Executor, input: { userId: string; tournamentId: string }, now = new Date()): Promise<TradingAccount> {
  await assertJackpotOpen(ex);
  const [row] = await ex
    .select({ entry: tournamentEntries, t: tournaments, account: tradingAccounts, name: users.name })
    .from(tournamentEntries)
    .innerJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .innerJoin(users, eq(users.id, tournamentEntries.userId))
    .leftJoin(tradingAccounts, eq(tradingAccounts.id, tournamentEntries.accountId))
    .where(and(eq(tournamentEntries.userId, input.userId), eq(tournamentEntries.tournamentId, input.tournamentId), ne(tournamentEntries.status, "pending")))
    .limit(1);
  if (!row) throw new DomainError("شما در این تورنومنت ثبت‌نام نکرده‌اید.");
  const { entry, t, account } = row;
  const state = retryState(t, entry, account, now);
  if (!state.allowed || !account) throw new DomainError(state.reason ?? "تلاش مجدد ممکن نیست.");
  const fresh = await newTournamentAccount(ex, t, entry, now);
  const moved = await ex
    .update(tournamentEntries)
    .set({ accountId: fresh.id, retriesUsed: entry.retriesUsed + 1 })
    .where(and(eq(tournamentEntries.id, entry.id), eq(tournamentEntries.accountId, account.id), eq(tournamentEntries.retriesUsed, entry.retriesUsed)))
    .returning({ id: tournamentEntries.id });
  if (!moved.length) throw new DomainError("حساب تازه شما قبلاً ساخته شده است؛ صفحه را دوباره باز کنید.");
  await logActivity(ex, {
    actorId: entry.userId,
    action: "tournament.retried",
    entityType: "tournament",
    entityId: t.id,
    summary: `${row.name} در تورنومنت «${t.name}» دوباره تلاش کرد (${faNum(entry.retriesUsed + 1)} از ${faNum(parseRules(t.rules).retries)}): حساب ${fresh.login} به جای ${account.login}`,
  });
  return fresh;
}

export async function grantEarlyBonus(ex: Executor, entry: TournamentEntry, t: Tournament, now = new Date()): Promise<TradingAccount | null> {
  const offer = parseRules(t.rules).earlyBonus;
  if (!offer.count || !offer.planId || entry.bonusOrderId) return null;
  const [given] = await ex
    .select({ n: count() })
    .from(tournamentEntries)
    .where(and(eq(tournamentEntries.tournamentId, t.id), isNotNull(tournamentEntries.bonusOrderId)));
  if ((given?.n ?? 0) >= offer.count) return null;
  const [plan] = await ex.select().from(plans).where(eq(plans.id, offer.planId)).limit(1);
  if (!plan) {
    console.error(`[tournament] early-bird plan ${offer.planId} of «${t.name}» no longer exists; no challenge given`);
    return null;
  }
  const rules = await getRuleSet(ex);
  const [order] = await ex
    .insert(orders)
    .values({
      userId: entry.userId,
      planId: plan.id,
      amountCents: 0,
      listPriceCents: plan.priceCents,
      status: "paid",
      paymentMethod: "tournament_bonus",
      paymentRef: `TJ-${entry.id.slice(0, 8).toUpperCase()}`,
      termsVersion: rules.version,
      termsAcceptedAt: now,
      rulesSnapshot: JSON.stringify(snapshotFromPlan(plan)),
      paidAt: now,
    })
    .returning();
  const [phase1] = await ex
    .insert(tradingAccounts)
    .values({ userId: entry.userId, orderId: order.id, planId: plan.id, phase: "phase1", status: "awaiting_credentials", platform: plan.platform, startingBalance: plan.accountSize })
    .returning();
  await ex.update(tournamentEntries).set({ bonusOrderId: order.id }).where(eq(tournamentEntries.id, entry.id));
  await logActivity(ex, {
    actorId: null,
    action: "tournament.early_bonus",
    entityType: "tournament",
    entityId: t.id,
    summary: `جایزه ثبت‌نام زودهنگام «${t.name}» (${(given?.n ?? 0) + 1} از ${offer.count}): حساب چالش ${sizeLabel(plan.accountSize)}`,
  });
  return (await getSiteSettings(ex)).delivery.autoPhase1 ? deliverAutomatically(ex, phase1.id) : phase1;
}
