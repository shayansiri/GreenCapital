import { and, count, desc, eq, gte, inArray, ne, sql, sum } from "drizzle-orm";
import { DEMO_USER_ID } from "./demo";
import type { Executor } from "@/server/db";
import { dayKeyOf } from "@/lib/trading/math";
import { activity, CHALLENGE_PHASES, orders, tickets, tradingAccounts, users } from "@/server/db/schema";

const DAY = 24 * 60 * 60 * 1000;

const dayKey = (d: Date) => dayKeyOf(+d, "Asia/Tehran");

export async function adminOverview(ex: Executor, days = 30) {
  const since = new Date(Date.now() - (days - 1) * DAY);
  since.setHours(0, 0, 0, 0);

  const [[revenue], [userCount], accountRows, ticketRows, [payouts], recentPaid, recentActivity] = await Promise.all([
    ex.select({ total: sum(orders.amountCents), n: count() }).from(orders).where(eq(orders.status, "paid")),
    ex.select({ n: count() }).from(users).where(and(eq(users.role, "user"), ne(users.id, DEMO_USER_ID))),
    ex.select({ phase: tradingAccounts.phase, status: tradingAccounts.status, n: count() })
      .from(tradingAccounts)
      .where(inArray(tradingAccounts.phase, CHALLENGE_PHASES))
      .groupBy(tradingAccounts.phase, tradingAccounts.status),
    ex.select({ type: tickets.type, n: count() })
      .from(tickets)
      .where(inArray(tickets.status, ["open", "in_review"]))
      .groupBy(tickets.type),
    ex.select({ total: sum(tickets.amountCents) })
      .from(tickets)
      .where(and(eq(tickets.type, "withdrawal"), eq(tickets.status, "approved"))),
    ex.select({ amountCents: orders.amountCents, paidAt: orders.paidAt })
      .from(orders)
      .where(and(eq(orders.status, "paid"), gte(orders.paidAt, since))),
    ex.select({ id: activity.id, summary: activity.summary, createdAt: activity.createdAt, actorName: users.name })
      .from(activity)
      .leftJoin(users, eq(users.id, activity.actorId))
      .orderBy(desc(activity.createdAt))
      .limit(8),
  ]);

  const series: { day: Date; key: string; cents: number; orders: number }[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(since.getTime() + i * DAY + 12 * 60 * 60 * 1000);
    series.push({ day, key: dayKey(day), cents: 0, orders: 0 });
  }
  const byKey = new Map(series.map((s) => [s.key, s]));
  for (const o of recentPaid) {
    if (!o.paidAt) continue;
    const slot = byKey.get(dayKey(o.paidAt));
    if (slot) {
      slot.cents += o.amountCents;
      slot.orders += 1;
    }
  }

  const accounts = { awaiting: 0, phase1: 0, phase2: 0, funded: 0, passed: 0, failed: 0 };
  for (const r of accountRows) {
    if (r.status === "awaiting_credentials") accounts.awaiting += r.n;
    if (r.status === "active" && (r.phase === "phase1" || r.phase === "phase2" || r.phase === "funded")) accounts[r.phase] += r.n;
    if (r.status === "passed") accounts.passed += r.n;
    if (r.status === "failed") accounts.failed += r.n;
  }
  const openTickets = Object.fromEntries(ticketRows.map((r) => [r.type, r.n])) as Record<string, number>;

  return {
    revenueCents: Number(revenue?.total ?? 0),
    paidOrders: revenue?.n ?? 0,
    users: userCount?.n ?? 0,
    payoutsCents: Number(payouts?.total ?? 0),
    accounts,
    openTickets,
    openTicketsTotal: ticketRows.reduce((a, r) => a + r.n, 0),
    revenueSeries: series,
    periodRevenueCents: series.reduce((a, s) => a + s.cents, 0),
    activity: recentActivity,
  };
}

export async function userOverview(ex: Executor, userId: string) {
  const [[payouts], [open]] = await Promise.all([
    ex.select({ total: sum(tickets.amountCents) })
      .from(tickets)
      .where(and(eq(tickets.userId, userId), eq(tickets.type, "withdrawal"), eq(tickets.status, "approved"))),
    ex.select({ n: count() })
      .from(tickets)
      .where(and(eq(tickets.userId, userId), sql`${tickets.status} in ('open','in_review')`)),
  ]);
  return { payoutsCents: Number(payouts?.total ?? 0), openTickets: open?.n ?? 0 };
}
