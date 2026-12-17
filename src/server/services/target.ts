import { and, asc, desc, eq, inArray, lt, notInArray } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { orders, plans, positions, tickets, tradeOrders, tradingAccounts, TARGET_PHASES, type Plan, type TradingAccount } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { faNum, money } from "@/lib/format";
import { isTargetPhase, TARGET_MONTHLY_LIMIT, TARGET_ROUND_DAYS, targetPrizeCents, targetRoundEndsAt } from "@/lib/target";
import { PHASE_LABEL } from "@/lib/labels";
import { assertFlat, deliverAutomatically } from "./accounts";
import { logActivity } from "./activity";

const PAYING_MS = 2 * 3_600_000;
const MONTH_MS = 30 * 86_400_000;

export async function targetLimitReason(ex: Executor, userId: string, plan: Pick<Plan, "id" | "kind" | "perUserLimit">, now = new Date()): Promise<string | null> {
  if (plan.kind !== "target") return null;
  const rows = await ex
    .select({ status: orders.status, createdAt: orders.createdAt, paidAt: orders.paidAt })
    .from(orders)
    .where(and(eq(orders.userId, userId), eq(orders.planId, plan.id), inArray(orders.status, ["paid", "pending"])));
  const live = rows.filter((r) => r.status === "paid" || +r.createdAt > +now - PAYING_MS);
  if (plan.perUserLimit != null && live.length >= plan.perUserLimit) {
    return plan.perUserLimit === 1 ? "این چالش فقط یک بار برای هر نفر است و شما آن را خریده‌اید" : `این چالش حداکثر ${faNum(plan.perUserLimit)} بار برای هر نفر است`;
  }
  const lastMonth = live.filter((r) => +(r.paidAt ?? r.createdAt) > +now - MONTH_MS).length;
  if (lastMonth >= TARGET_MONTHLY_LIMIT) return `از هر سایز چالش هدف حداکثر ${faNum(TARGET_MONTHLY_LIMIT)} بار در ۳۰ روز می‌توان خرید`;
  return null;
}

export async function assertCanBuyTarget(ex: Executor, userId: string, plan: Pick<Plan, "id" | "kind" | "perUserLimit">, now = new Date()) {
  const reason = await targetLimitReason(ex, userId, plan, now);
  if (reason) throw new DomainError(`${reason}.`);
}

export async function passTargetRound(ex: Executor, accountId: string, actorId: string | null): Promise<TradingAccount | null> {
  const [account] = await ex.select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).limit(1);
  if (!account || !isTargetPhase(account.phase)) throw new DomainError("این حساب چالش هدف نیست.");
  if (account.status !== "active") return null;
  await assertFlat(ex, account.id, "پیش از پاس شدن");
  await ex
    .update(tradingAccounts)
    .set({ status: "passed", passedAt: new Date(), statusNote: null })
    .where(and(eq(tradingAccounts.id, account.id), eq(tradingAccounts.status, "active")));

  let next: TradingAccount | null = null;
  if (account.phase === "target1") {
    const [existing] = await ex.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, account.id)).limit(1);
    if (existing) next = existing;
    else {
      const [created] = await ex
        .insert(tradingAccounts)
        .values({
          userId: account.userId,
          orderId: account.orderId,
          planId: account.planId,
          parentId: account.id,
          phase: "target2",
          status: "awaiting_credentials",
          platform: account.platform,
          startingBalance: account.startingBalance,
        })
        .returning();
      next = await deliverAutomatically(ex, created.id);
    }
  }
  const [order] = await ex.select({ rules: orders.rulesSnapshot }).from(orders).where(eq(orders.id, account.orderId)).limit(1);
  await logActivity(ex, {
    actorId,
    action: "account.passed",
    entityType: "account",
    entityId: account.id,
    summary:
      account.phase === "target1"
        ? `حساب ${account.login ?? ""} مرحله چالشِ چالش هدف را پاس کرد و مرحله پرداخت با شماره ${next?.login ?? ""} صادر شد`
        : `حساب ${account.login ?? ""} مرحله پرداختِ چالش هدف را پاس کرد؛ جایزه ${money(targetPrizeCents(account.startingBalance, order?.rules))} آماده درخواست است`,
  });
  return next;
}

export type TargetRound = Pick<
  TradingAccount,
  "id" | "phase" | "status" | "statusNote" | "login" | "passwordEnc" | "balanceCents" | "equityCents" | "startingBalance" | "credentialsAssignedAt" | "passedAt" | "failedAt"
> & { endsAt: number | null };

export type TargetChallenge = {
  orderId: string;
  planId: string;
  planName: string;
  boughtAt: Date;
  prizeCents: number;
  lossCents: number;
  targetCents: number;
  rounds: TargetRound[];
  prize: { ticketId: string; number: number; status: string; amountCents: number | null } | null;
};

export async function myTargetChallenges(ex: Executor, userId: string): Promise<TargetChallenge[]> {
  const rows = await ex
    .select({ a: tradingAccounts, planName: plans.name, rules: orders.rulesSnapshot, boughtAt: orders.createdAt })
    .from(tradingAccounts)
    .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
    .innerJoin(orders, eq(orders.id, tradingAccounts.orderId))
    .where(and(eq(tradingAccounts.userId, userId), inArray(tradingAccounts.phase, TARGET_PHASES)))
    .orderBy(desc(orders.createdAt), asc(tradingAccounts.createdAt));
  const passedPayout = rows.filter((r) => r.a.phase === "target2").map((r) => r.a.id);
  const prizeRows = passedPayout.length
    ? await ex
        .select({ id: tickets.id, number: tickets.number, status: tickets.status, accountId: tickets.accountId, amountCents: tickets.amountCents })
        .from(tickets)
        .where(and(eq(tickets.type, "target_prize"), inArray(tickets.accountId, passedPayout)))
        .orderBy(desc(tickets.createdAt))
    : [];
  const byOrder = new Map<string, TargetChallenge>();
  for (const r of rows) {
    let c = byOrder.get(r.a.orderId);
    if (!c) {
      let loss = 4;
      try {
        loss = (JSON.parse(r.rules) as { maxTotalLoss?: number }).maxTotalLoss ?? 4;
      } catch {
      }
      const prize = targetPrizeCents(r.a.startingBalance, r.rules);
      c = { orderId: r.a.orderId, planId: r.a.planId, planName: r.planName, boughtAt: r.boughtAt, prizeCents: prize, lossCents: Math.round(r.a.startingBalance * loss), targetCents: prize, rounds: [], prize: null };
      byOrder.set(r.a.orderId, c);
    }
    const { id, phase, status, statusNote, login, passwordEnc, balanceCents, equityCents, startingBalance, credentialsAssignedAt, passedAt, failedAt } = r.a;
    c.rounds.push({ id, phase, status, statusNote, login, passwordEnc, balanceCents, equityCents, startingBalance, credentialsAssignedAt, passedAt, failedAt, endsAt: credentialsAssignedAt ? targetRoundEndsAt(credentialsAssignedAt) : null });
    const ticket = prizeRows.find((t) => t.accountId === id);
    if (ticket) c.prize = { ticketId: ticket.id, number: ticket.number, status: ticket.status, amountCents: ticket.amountCents };
  }
  return [...byOrder.values()];
}

export async function expireIdleTargetRounds(ex: Executor, now: Date, held: string[] = []): Promise<number> {
  const due = await ex
    .select({ id: tradingAccounts.id, login: tradingAccounts.login, phase: tradingAccounts.phase })
    .from(tradingAccounts)
    .where(
      and(
        inArray(tradingAccounts.phase, TARGET_PHASES),
        eq(tradingAccounts.status, "active"),
        lt(tradingAccounts.credentialsAssignedAt, new Date(+now - TARGET_ROUND_DAYS * 86_400_000)),
        held.length ? notInArray(tradingAccounts.id, held) : undefined,
        notInArray(tradingAccounts.id, ex.select({ id: positions.accountId }).from(positions).where(eq(positions.status, "open"))),
        notInArray(tradingAccounts.id, ex.select({ id: tradeOrders.accountId }).from(tradeOrders).where(eq(tradeOrders.status, "pending"))),
      ),
    );
  let n = 0;
  for (const a of due) {
    const note = `مهلت ${faNum(TARGET_ROUND_DAYS)} روزه ${PHASE_LABEL[a.phase]} بدون رسیدن به هدف تمام شد.`;
    const done = await ex
      .update(tradingAccounts)
      .set({ status: "failed", statusNote: note, failedAt: now })
      .where(and(eq(tradingAccounts.id, a.id), eq(tradingAccounts.status, "active")))
      .returning({ id: tradingAccounts.id });
    if (!done.length) continue;
    n++;
    await logActivity(ex, { actorId: null, action: "account.breached", entityType: "account", entityId: a.id, summary: `حساب ${a.login ?? ""} (${PHASE_LABEL[a.phase]}) ناموفق شد: ${note}` });
  }
  return n;
}
