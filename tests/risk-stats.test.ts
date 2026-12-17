import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { orders, plans, tickets, tradingAccounts, users } from "@/server/db/schema";
import { pctOf, periodStart, riskStats } from "@/server/services/risk-stats";
import { ensureTournamentPlan } from "@/server/services/tournament-accounts";

const DAY = 86_400_000;
const now = Date.now();
let seq = 0;

describe("the admin's risk figures", async () => {
  await ensureTournamentPlan(db);
  const [trader] = await db.insert(users).values({ name: "خریدار", email: "risk-trader@test.ir", passwordHash: "x" }).returning();
  const [other] = await db.insert(users).values({ name: "خریدار دوم", email: "risk-other@test.ir", passwordHash: "x" }).returning();
  const plan = async (size: number, priceCents: number) =>
    (
      await db
        .insert(plans)
        .values({ name: `چالش ${size}`, accountSize: size, priceCents, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
        .returning()
    )[0];
  const small = await plan(13_000, 99_00);
  const big = await plan(57_000, 299_00);

  const order = async (p: typeof small, opts: { daysAgo?: number; userId?: string; amountCents?: number; planId?: string } = {}) =>
    (
      await db
        .insert(orders)
        .values({
          userId: opts.userId ?? trader.id,
          planId: opts.planId ?? p.id,
          amountCents: opts.amountCents ?? p.priceCents,
          listPriceCents: p.priceCents,
          status: "paid",
          paymentMethod: "usdt_trc20",
          termsVersion: "t",
          termsAcceptedAt: new Date(),
          rulesSnapshot: "{}",
          paidAt: new Date(now - (opts.daysAgo ?? 1) * DAY),
        })
        .returning()
    )[0];
  type Acc = { phase: "phase1" | "phase2" | "funded"; status: "awaiting_credentials" | "active" | "passed" | "failed" | "closed"; note?: string; balance?: number; days?: number };
  const accounts = async (o: Awaited<ReturnType<typeof order>>, p: typeof small, list: Acc[]) => {
    const made = [];
    for (const a of list) {
      const [row] = await db
        .insert(tradingAccounts)
        .values({
          userId: o.userId,
          orderId: o.id,
          planId: p.id,
          phase: a.phase,
          status: a.status,
          statusNote: a.note ?? null,
          platform: "Green Trader",
          startingBalance: p.accountSize,
          balanceCents: a.balance ?? p.accountSize * 100,
          credentialsAssignedAt: a.status === "awaiting_credentials" ? null : new Date(now - 30 * DAY),
          passedAt: a.status === "passed" ? new Date(now - 30 * DAY + (a.days ?? 4) * DAY) : null,
          login: a.status === "awaiting_credentials" ? null : `R${++seq}`,
        })
        .returning();
      made.push(row);
    }
    return made;
  };
  const withdrawal = async (accountId: string, amountCents: number, status: "approved" | "open") =>
    db.insert(tickets).values({ number: 70_000 + ++seq, userId: trader.id, accountId, type: "withdrawal", subject: "برداشت", status, amountCents, requestedAmountCents: amountCents });

  await accounts(await order(small), small, [{ phase: "phase1", status: "failed", note: "عبور از حد ضرر روزانه: اکوییتی…" }]);
  await accounts(await order(small), small, [
    { phase: "phase1", status: "passed", days: 4 },
    { phase: "phase2", status: "failed", note: "عبور از حد ضرر کلی: اکوییتی…" },
  ]);
  const [, , fundedSmall] = await accounts(await order(small), small, [
    { phase: "phase1", status: "passed", days: 6 },
    { phase: "phase2", status: "passed", days: 10 },
    { phase: "funded", status: "active", balance: 14_000_00 },
  ]);
  await accounts(await order(small, { userId: other.id }), small, [{ phase: "phase1", status: "active" }]);
  await withdrawal(fundedSmall.id, 400_00, "open");
  const [, , paidOut] = await accounts(await order(big), big, [
    { phase: "phase1", status: "passed" },
    { phase: "phase2", status: "passed" },
    { phase: "funded", status: "closed" },
    { phase: "funded", status: "active" },
  ]);
  await withdrawal(paidOut.id, 1_500_00, "approved");
  await accounts(await order(big), big, [
    { phase: "phase1", status: "passed" },
    { phase: "phase2", status: "passed" },
    { phase: "funded", status: "failed", note: "معامله در زمان اخبار" },
  ]);
  await accounts(await order(small, { daysAgo: 200 }), small, [{ phase: "phase1", status: "failed", note: "عبور از حد ضرر کلی" }]);
  await order(small, { amountCents: 0 });
  await order(small, { planId: "tournament-plan", amountCents: 25_00 });

  it("counts sales, phases, Real accounts and payouts by account size, with their rates", async () => {
    const s = await riskStats(db, null);
    const smallRow = s.bySize.find((r) => r.size === 13_000)!;
    const bigRow = s.bySize.find((r) => r.size === 57_000)!;
    expect(smallRow).toMatchObject({ sales: 6, free: 1, revenueCents: 5 * 99_00 });
    expect(bigRow).toMatchObject({ sales: 2, revenueCents: 2 * 299_00 });
    expect(smallRow.phase1).toMatchObject({ passed: 2, failed: 2, active: 1 });
    expect(smallRow.phase2).toMatchObject({ passed: 1, failed: 1 });
    expect(smallRow.funded).toMatchObject({ issued: 1, active: 1, failed: 0, paidOut: 0 });
    expect(bigRow.funded).toMatchObject({ issued: 2, active: 1, failed: 1, paidOut: 1 });
    expect(bigRow).toMatchObject({ payouts: 1, payoutCents: 1_500_00 });
    expect(pctOf(smallRow.phase1.passed, smallRow.phase1.passed + smallRow.phase1.failed)).toBe(50);
    expect(s.total.sales).toBe(smallRow.sales + bigRow.sales);

    expect(s.liabilityCents).toBe(800_00);
    expect(s).toMatchObject({ pendingPayoutCents: 400_00, pendingPayouts: 1, fundedCapital: 13_000 + 57_000 });
    expect(s.failReasons.phase1).toEqual({ daily: 1, total: 1, floating: 0, other: 0 });
    expect(s.failReasons.phase2).toEqual({ daily: 0, total: 1, floating: 0, other: 0 });
    expect(s.failReasons.funded).toEqual({ daily: 0, total: 0, floating: 0, other: 1 });
    expect(s.avgDaysToPass.phase1).toBeCloseTo(4.5, 5);
    expect(s.buyers).toEqual({ unique: 2, repeat: 1 });
    expect(s.tournaments.feesCents).toBe(25_00);
  });

  it("follows only the challenges sold in the period", async () => {
    const s = await riskStats(db, periodStart(90));
    const smallRow = s.bySize.find((r) => r.size === 13_000)!;
    expect(smallRow.sales).toBe(5);
    expect(smallRow.phase1.failed).toBe(1);
    expect(periodStart(0)).toBeNull();
  });
});
