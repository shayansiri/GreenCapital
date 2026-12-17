import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { loginEvents, orders, plans, referralRewards, tradingAccounts, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import {
  addReferralPartner,
  attachReferrer,
  ensureReferralCode,
  getReferralSettings,
  invitations,
  issueMonthlyPrizes,
  monthlyRanking,
  myReferrals,
  pendingPeriods,
  periodLabel,
  periodOf,
  periodRange,
  referralAdmin,
  referrerByCode,
  removeReferralPartner,
  restoreReferral,
  voidReferral,
} from "@/server/services/referrals";

let seq = 0;
async function user(role: "user" | "admin" = "user") {
  seq++;
  const [u] = await db.insert(users).values({ name: `کاربر تست${seq}`, email: `r${seq}@ref.test`, passwordHash: "x", role }).returning();
  return u;
}

async function plan(size: number) {
  const [p] = await db
    .insert(plans)
    .values({ name: `چالش ${size}`, accountSize: size, priceCents: size / 10, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
    .returning();
  return p;
}

const buy = (userId: string, planId: string) => purchaseChallenge(db, { userId, planId, acceptTerms: true, paymentMethod: "usdt_trc20" });

async function friendOf(code: string) {
  const f = await user();
  expect(await attachReferrer(db, f.id, code)).toBe(true);
  return f;
}

describe("months", () => {
  it("are Persian calendar months in Tehran time", () => {
    const [a, b] = periodRange("1405-09");
    expect(a.toISOString()).toBe("2026-11-21T20:30:00.000Z");
    expect(b.toISOString()).toBe("2026-12-21T20:30:00.000Z");
    expect(periodOf(new Date("2026-11-21T20:29:00Z"))).toBe("1405-08");
    expect(periodOf(new Date("2026-11-21T20:30:00Z"))).toBe("1405-09");
    expect(periodLabel("1405-09")).toBe("آذر ۱۴۰۵");
    expect(periodRange("1405-12")[1]).toEqual(periodRange("1406-01")[0]);
  });
});

describe("invite friends", async () => {
  const admin = await user("admin");
  const p2 = await plan(2_000);
  await plan(5_000);
  await plan(10_000);
  await plan(25_000);
  const buyable = await plan(1_000);

  it("gives each user a code once, and a sign-up through it is remembered once", async () => {
    const inviter = await user();
    const code = await ensureReferralCode(db, inviter.id);
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(await ensureReferralCode(db, inviter.id)).toBe(code);
    expect((await referrerByCode(db, code.toLowerCase()))?.id).toBe(inviter.id);
    const friend = await friendOf(code);
    const other = await user();
    expect(await attachReferrer(db, friend.id, await ensureReferralCode(db, other.id))).toBe(false);
    expect(await attachReferrer(db, inviter.id, code)).toBe(false);
    expect(await attachReferrer(db, (await user()).id, "NOPE99")).toBe(false);
    const [f] = await db.select().from(users).where(eq(users.id, friend.id));
    expect(f.referredBy).toBe(inviter.id);
  });

  it("counts a friend only after a paid challenge; the third gives the 2,000 $ challenge, once", async () => {
    expect((await getReferralSettings(db)).thresholdPlanId).toBe(p2.id);
    const inviter = await user();
    const code = await ensureReferralCode(db, inviter.id);
    const [a, b, c, d] = [await friendOf(code), await friendOf(code), await friendOf(code), await friendOf(code)];
    expect((await invitations(db, { referrerId: inviter.id })).every((i) => i.status === "pending")).toBe(true);
    await buy(a.id, buyable.id);
    await buy(b.id, buyable.id);
    expect(await db.select().from(referralRewards).where(eq(referralRewards.userId, inviter.id))).toHaveLength(0);
    await buy(c.id, buyable.id);
    const rewards = await db.select().from(referralRewards).where(eq(referralRewards.userId, inviter.id));
    expect(rewards).toHaveLength(1);
    expect(rewards[0]).toMatchObject({ kind: "threshold", invites: 3, planId: p2.id });
    const [order] = await db.select().from(orders).where(eq(orders.id, rewards[0].orderId!));
    expect(order).toMatchObject({ status: "paid", amountCents: 0, paymentMethod: "referral_bonus", userId: inviter.id });
    const [acc] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, order.id));
    expect(acc).toMatchObject({ phase: "phase1", startingBalance: 2_000, userId: inviter.id });
    await buy(d.id, buyable.id);
    expect(await db.select().from(referralRewards).where(eq(referralRewards.userId, inviter.id))).toHaveLength(1);
    const mine = await myReferrals(db, inviter.id);
    expect(mine.counted).toBe(4);
    expect(mine.thresholdReward?.size).toBe(2_000);
  });

  it("does not count a friend on the inviter's device, a voided one, or one whose purchase was refunded", async () => {
    const inviter = await user();
    const code = await ensureReferralCode(db, inviter.id);
    const twin = await friendOf(code);
    const refunded = await friendOf(code);
    const voided = await friendOf(code);
    await db.insert(loginEvents).values([
      { userId: inviter.id, kind: "site", fingerprint: "fp-same" },
      { userId: twin.id, kind: "register", fingerprint: "fp-same" },
    ]);
    for (const f of [twin, refunded, voided]) await buy(f.id, buyable.id);
    await db.update(orders).set({ status: "refunded" }).where(eq(orders.userId, refunded.id));
    await voidReferral(db, { userId: voided.id, reason: "حساب تکراری", adminId: admin.id });
    const list = await invitations(db, { referrerId: inviter.id });
    const status = (id: string) => list.find((i) => i.userId === id)?.status;
    expect(status(twin.id)).toBe("same_device");
    expect(status(refunded.id)).toBe("pending");
    expect(status(voided.id)).toBe("voided");
    await restoreReferral(db, { userId: voided.id, adminId: admin.id });
    expect((await invitations(db, { referrerId: inviter.id })).find((i) => i.userId === voided.id)?.status).toBe("counted");
  });

  it("ranks a month by invitations counted in it and gives its first three their prizes once it is over", async () => {
    const period = "1405-07";
    const [start] = periodRange(period);
    const at = (days: number) => new Date(+start + days * 86_400_000);
    const inviters = [await user(), await user(), await user(), await user()];
    const counts = [2, 4, 2, 1];
    for (const [k, inviter] of inviters.entries()) {
      const code = await ensureReferralCode(db, inviter.id);
      for (let n = 0; n < counts[k]; n++) {
        const f = await friendOf(code);
        const { order } = await buy(f.id, buyable.id);
        await db.update(orders).set({ paidAt: at(k === 0 ? 1 + n : 5 + n) }).where(eq(orders.id, order.id));
      }
    }
    const ranking = await monthlyRanking(db, period);
    expect(ranking.map((r) => [r.userId, r.invites])).toEqual([
      [inviters[1].id, 4],
      [inviters[0].id, 2],
      [inviters[2].id, 2],
      [inviters[3].id, 1],
    ]);
    await expect(issueMonthlyPrizes(db, period, admin.id, at(10))).rejects.toThrow(/تمام نشده/);
    const after = new Date(+periodRange(period)[1] + 3_600_000);
    expect(await pendingPeriods(db, after)).toContain(period);
    const given = await issueMonthlyPrizes(db, period, admin.id, after);
    expect(given.map((g) => [g.userId, g.rank])).toEqual([
      [inviters[1].id, 1],
      [inviters[0].id, 2],
      [inviters[2].id, 3],
    ]);
    const sizes = await Promise.all(given.map(async (g) => (await db.select().from(plans).where(eq(plans.id, g.planId)))[0].accountSize));
    expect(sizes).toEqual([25_000, 10_000, 5_000]);
    const accounts = await db.select().from(tradingAccounts).where(and(eq(tradingAccounts.userId, inviters[1].id), eq(tradingAccounts.startingBalance, 25_000)));
    expect(accounts).toHaveLength(1);
    await expect(issueMonthlyPrizes(db, period, admin.id, after)).rejects.toThrow(/قبلاً/);
    expect(await pendingPeriods(db, after)).not.toContain(period);
  });

  it("leaves partners out of the monthly contest: its table, its unissued months and its prizes", async () => {
    const period = "1405-06";
    const [start, end] = periodRange(period);
    const at = (days: number) => new Date(+start + days * 86_400_000);
    const partner = await user();
    const [a, b] = [await user(), await user()];
    for (const [inviter, n, day] of [
      [partner, 5, 1],
      [a, 2, 3],
      [b, 1, 4],
    ] as const) {
      const code = await ensureReferralCode(db, inviter.id);
      for (let k = 0; k < n; k++) {
        const f = await friendOf(code);
        const { order } = await buy(f.id, buyable.id);
        await db.update(orders).set({ paidAt: at(day + k / 10) }).where(eq(orders.id, order.id));
      }
    }
    expect((await monthlyRanking(db, period)).map((r) => r.userId)).toEqual([partner.id, a.id, b.id]);

    expect(await addReferralPartner(db, { who: (await ensureReferralCode(db, partner.id)).toLowerCase(), note: "مجموعه همکار الف", adminId: admin.id })).toBe(partner.name);
    await expect(addReferralPartner(db, { who: partner.email.toUpperCase(), note: "", adminId: admin.id })).rejects.toThrow(/از قبل همکار/);
    await expect(addReferralPartner(db, { who: "nobody@nowhere.test", note: "", adminId: admin.id })).rejects.toThrow(/پیدا نشد/);

    const ranking = await monthlyRanking(db, period);
    expect(ranking.map((r) => [r.userId, r.rank])).toEqual([
      [a.id, 1],
      [b.id, 2],
    ]);
    const mine = await myReferrals(db, partner.id, at(10));
    expect(mine).toMatchObject({ partner: true, myRank: null, counted: 5 });
    expect(mine.ranking.map((r) => r.invites)).toEqual([2, 1]);
    expect((await myReferrals(db, a.id, at(10))).partner).toBe(false);

    const panel = await referralAdmin(db, at(10));
    expect(panel.partners.find((p) => p.userId === partner.id)).toMatchObject({ note: "مجموعه همکار الف", monthInvites: 5, totalInvites: 5 });
    expect(panel.ranking.some((r) => r.userId === partner.id)).toBe(false);

    const given = await issueMonthlyPrizes(db, period, admin.id, new Date(+end + 3_600_000));
    expect(given.map((g) => [g.userId, g.rank])).toEqual([
      [a.id, 1],
      [b.id, 2],
    ]);

    await removeReferralPartner(db, { userId: partner.id, adminId: admin.id });
    expect((await monthlyRanking(db, period))[0].userId).toBe(partner.id);
    await expect(removeReferralPartner(db, { userId: partner.id, adminId: admin.id })).rejects.toThrow(/همکار نیست/);
  });

  it("does not list a month whose only invitations are a partner's as waiting for prizes", async () => {
    const period = "1405-05";
    const [start, end] = periodRange(period);
    const partner = await user();
    const f = await friendOf(await ensureReferralCode(db, partner.id));
    const { order } = await buy(f.id, buyable.id);
    await db.update(orders).set({ paidAt: new Date(+start + 86_400_000) }).where(eq(orders.id, order.id));
    const after = new Date(+end + 3_600_000);
    expect(await pendingPeriods(db, after)).toContain(period);
    await addReferralPartner(db, { who: partner.email, note: "", adminId: admin.id });
    expect(await pendingPeriods(db, after)).not.toContain(period);
  });
});
