import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { orders, plans, tickets, tournamentEntries, tradingAccounts } from "@/server/db/schema";
import { withdrawalShare } from "@/lib/payouts";
import { DEMO_USER_ID } from "./demo";
import { TOURNAMENT_PLAN_ID } from "./tournament-accounts";


const DAY = 86_400_000;

export type PhaseStats = {
  started: number;
  active: number;
  passed: number;
  failed: number;
  awaiting: number;
};

export type SizeStats = {
  size: number;
  sales: number;
  free: number;
  revenueCents: number;
  discountCents: number;
  phase1: PhaseStats;
  phase2: PhaseStats;
  funded: {
    issued: number;
    active: number;
    failed: number;
    paidOut: number;
    awaiting: number;
  };
  payouts: number;
  payoutCents: number;
};

export type FailReasons = { daily: number; total: number; floating: number; other: number };

export type RiskStats = {
  since: Date | null;
  bySize: SizeStats[];
  total: SizeStats;
  liabilityCents: number;
  pendingPayoutCents: number;
  pendingPayouts: number;
  fundedCapital: number;
  avgDaysToPass: { phase1: number | null; phase2: number | null };
  failReasons: { phase1: FailReasons; phase2: FailReasons; funded: FailReasons };
  buyers: { unique: number; repeat: number };
  tournaments: { feesCents: number; prizesPaidCents: number; prizesPendingCents: number };
};

const emptyPhase = (): PhaseStats => ({ started: 0, active: 0, passed: 0, failed: 0, awaiting: 0 });
const emptySize = (size: number): SizeStats => ({
  size,
  sales: 0,
  free: 0,
  revenueCents: 0,
  discountCents: 0,
  phase1: emptyPhase(),
  phase2: emptyPhase(),
  funded: { issued: 0, active: 0, failed: 0, paidOut: 0, awaiting: 0 },
  payouts: 0,
  payoutCents: 0,
});

function failReason(note: string | null): keyof FailReasons {
  if (note?.includes("حد ضرر روزانه")) return "daily";
  if (note?.includes("حد ضرر کلی")) return "total";
  if (note?.includes("حد ریسک شناور")) return "floating";
  return "other";
}

export async function riskStats(ex: Executor, since: Date | null): Promise<RiskStats> {
  const inPeriod = and(
    eq(orders.status, "paid"),
    ne(orders.planId, TOURNAMENT_PLAN_ID),
    ne(orders.userId, DEMO_USER_ID),
    since ? gte(orders.paidAt, since) : undefined,
  );
  const [sold, accounts, paid, pending, tournamentFees, prizes] = await Promise.all([
    ex
      .select({ id: orders.id, userId: orders.userId, size: plans.accountSize, amountCents: orders.amountCents, discountCents: orders.discountCents })
      .from(orders)
      .innerJoin(plans, eq(plans.id, orders.planId))
      .where(and(inPeriod, eq(plans.kind, "challenge"))),
    ex
      .select({
        orderId: tradingAccounts.orderId,
        phase: tradingAccounts.phase,
        status: tradingAccounts.status,
        statusNote: tradingAccounts.statusNote,
        startingBalance: tradingAccounts.startingBalance,
        balanceCents: tradingAccounts.balanceCents,
        credentialsAssignedAt: tradingAccounts.credentialsAssignedAt,
        passedAt: tradingAccounts.passedAt,
        profitSplit: plans.profitSplit,
      })
      .from(tradingAccounts)
      .innerJoin(orders, eq(orders.id, tradingAccounts.orderId))
      .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
      .where(and(inPeriod, inArray(tradingAccounts.phase, ["phase1", "phase2", "funded"]))),
    ex
      .select({ orderId: tradingAccounts.orderId, amountCents: tickets.amountCents })
      .from(tickets)
      .innerJoin(tradingAccounts, eq(tradingAccounts.id, tickets.accountId))
      .innerJoin(orders, eq(orders.id, tradingAccounts.orderId))
      .where(and(eq(tickets.type, "withdrawal"), eq(tickets.status, "approved"), inPeriod)),
    ex
      .select({ n: sql<number>`count(*)`, total: sql<number>`coalesce(sum(${tickets.amountCents}), 0)` })
      .from(tickets)
      .where(and(eq(tickets.type, "withdrawal"), inArray(tickets.status, ["open", "in_review"]))),
    ex
      .select({ total: sql<number>`coalesce(sum(${orders.amountCents}), 0)` })
      .from(orders)
      .where(and(eq(orders.status, "paid"), eq(orders.planId, TOURNAMENT_PLAN_ID), since ? gte(orders.paidAt, since) : undefined)),
    ex
      .select({ status: tournamentEntries.payoutStatus, total: sql<number>`coalesce(sum(${tournamentEntries.prizeCents}), 0)` })
      .from(tournamentEntries)
      .innerJoin(orders, eq(orders.id, tournamentEntries.orderId))
      .where(and(inArray(tournamentEntries.payoutStatus, ["pending", "paid"]), since ? gte(orders.paidAt, since) : undefined))
      .groupBy(tournamentEntries.payoutStatus),
  ]);

  const sizeOf = new Map(sold.map((o) => [o.id, o.size]));
  const rows = new Map<number, SizeStats>();
  const row = (size: number) => rows.get(size) ?? rows.set(size, emptySize(size)).get(size)!;
  for (const o of sold) {
    const r = row(o.size);
    r.sales++;
    if (o.amountCents === 0) r.free++;
    r.revenueCents += o.amountCents;
    r.discountCents += o.discountCents;
  }

  const none = (): FailReasons => ({ daily: 0, total: 0, floating: 0, other: 0 });
  const failReasons = { phase1: none(), phase2: none(), funded: none() };
  const passDays = { phase1: [] as number[], phase2: [] as number[] };
  const fundedOf = new Map<string, { issued: boolean; active: boolean; failed: boolean; awaiting: boolean }>();
  let liabilityCents = 0;
  let fundedCapital = 0;
  for (const a of accounts) {
    const size = sizeOf.get(a.orderId);
    if (size === undefined) continue;
    if (a.phase === "funded") {
      const f = fundedOf.get(a.orderId) ?? { issued: false, active: false, failed: false, awaiting: false };
      if (a.status === "awaiting_credentials") f.awaiting = true;
      else f.issued = true;
      if (a.status === "active") {
        f.active = true;
        fundedCapital += a.startingBalance;
        liabilityCents += withdrawalShare(a)?.shareCents ?? 0;
      }
      if (a.status === "failed") {
        f.failed = true;
        failReasons.funded[failReason(a.statusNote)]++;
      }
      fundedOf.set(a.orderId, f);
      continue;
    }
    if (a.phase !== "phase1" && a.phase !== "phase2") continue;
    const phase = a.phase;
    const p = row(size)[phase];
    if (a.status === "awaiting_credentials") p.awaiting++;
    else p.started++;
    if (a.status === "active") p.active++;
    if (a.status === "passed") {
      p.passed++;
      if (a.passedAt && a.credentialsAssignedAt) passDays[phase].push((+a.passedAt - +a.credentialsAssignedAt) / DAY);
    }
    if (a.status === "failed") {
      p.failed++;
      failReasons[phase][failReason(a.statusNote)]++;
    }
  }
  for (const [orderId, f] of fundedOf) {
    const r = row(sizeOf.get(orderId)!);
    if (f.issued) r.funded.issued++;
    if (f.awaiting && !f.issued) r.funded.awaiting++;
    if (f.active) r.funded.active++;
    else if (f.failed) r.funded.failed++;
  }
  const paidOrders = new Set<string>();
  for (const w of paid) {
    const r = row(sizeOf.get(w.orderId)!);
    r.payouts++;
    r.payoutCents += w.amountCents ?? 0;
    if (!paidOrders.has(w.orderId)) {
      paidOrders.add(w.orderId);
      r.funded.paidOut++;
    }
  }

  const bySize = [...rows.values()].sort((a, b) => a.size - b.size);
  const total = emptySize(0);
  for (const r of bySize) {
    for (const k of ["sales", "free", "revenueCents", "discountCents", "payouts", "payoutCents"] as const) total[k] += r[k];
    for (const ph of ["phase1", "phase2"] as const) for (const k of Object.keys(total[ph]) as (keyof PhaseStats)[]) total[ph][k] += r[ph][k];
    for (const k of Object.keys(total.funded) as (keyof SizeStats["funded"])[]) total.funded[k] += r.funded[k];
  }

  const buys = new Map<string, number>();
  for (const o of sold) buys.set(o.userId, (buys.get(o.userId) ?? 0) + 1);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  return {
    since,
    bySize,
    total,
    liabilityCents,
    pendingPayoutCents: Number(pending[0]?.total ?? 0),
    pendingPayouts: Number(pending[0]?.n ?? 0),
    fundedCapital,
    avgDaysToPass: { phase1: avg(passDays.phase1), phase2: avg(passDays.phase2) },
    failReasons,
    buyers: { unique: buys.size, repeat: [...buys.values()].filter((n) => n > 1).length },
    tournaments: {
      feesCents: Number(tournamentFees[0]?.total ?? 0),
      prizesPaidCents: Number(prizes.find((p) => p.status === "paid")?.total ?? 0),
      prizesPendingCents: Number(prizes.find((p) => p.status === "pending")?.total ?? 0),
    },
  };
}

export const pctOf = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);

export const RISK_PERIODS = [0, 30, 90, 365] as const;
export const periodStart = (days: number, now = new Date()) => (days > 0 ? new Date(+now - days * DAY) : null);
