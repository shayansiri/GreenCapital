import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { orders, plans, tradingAccounts, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { markPassed } from "@/server/services/accounts";
import { ticketAccountOptions } from "@/server/services/tickets";
import { accountCounts, challengeLimitReason } from "@/server/services/account-limits";
import { DEFAULT_RULE_ITEMS, plainRuleText } from "@/lib/site-rules";

let seq = 0;
async function user(role: "user" | "admin" = "user") {
  seq++;
  const [u] = await db.insert(users).values({ name: `محدود${seq}`, email: `l${seq}@limits.test`, passwordHash: "x", role }).returning();
  return u;
}

describe("how many accounts one person holds", async () => {
  const admin = await user("admin");
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش ۵K", accountSize: 5_000, priceCents: 4_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 })
    .returning();
  const buy = (userId: string) => purchaseChallenge(db, { userId, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });

  it("sells at most four live challenges, counting payments in progress", async () => {
    const u = await user();
    const bought = [];
    for (let i = 0; i < 4; i++) bought.push((await buy(u.id)).account);
    await expect(buy(u.id)).rejects.toThrow(/حداکثر ۴ حساب چالش فعال/);
    expect(await challengeLimitReason(db, u.id)).toMatch(/۴ حساب چالش فعال دارید/);

    await db.update(tradingAccounts).set({ status: "failed" }).where(eq(tradingAccounts.id, bought[0].id));
    expect(await challengeLimitReason(db, u.id)).toBeNull();
    const [paying] = await db
      .insert(orders)
      .values({ userId: u.id, planId: plan.id, amountCents: 4_900, paymentMethod: "paystar", termsVersion: "x", termsAcceptedAt: new Date(), rulesSnapshot: "{}" })
      .returning();
    await expect(buy(u.id)).rejects.toThrow(/۱ پرداخت در جریان/);
    await db.update(orders).set({ createdAt: new Date(Date.now() - 3 * 3_600_000) }).where(eq(orders.id, paying.id));
    await expect(buy(u.id)).resolves.toBeTruthy();
    expect(await accountCounts(db, u.id)).toMatchObject({ challenges: 4, real: 0 });
  });

  it("passing Phase 1 keeps the count, passing Phase 2 turns a challenge into a Real account", async () => {
    const u = await user();
    const { account } = await buy(u.id);
    await db.update(tradingAccounts).set({ status: "active", login: `9${seq}01` }).where(eq(tradingAccounts.id, account.id));
    const phase2 = await markPassed(db, { accountId: account.id, adminId: admin.id });
    expect(await accountCounts(db, u.id)).toMatchObject({ challenges: 1, real: 0 });
    await db.update(tradingAccounts).set({ status: "active", login: `9${seq}02` }).where(eq(tradingAccounts.id, phase2.id));
    await markPassed(db, { accountId: phase2.id, adminId: admin.id });
    expect(await accountCounts(db, u.id)).toMatchObject({ challenges: 0, real: 1 });
  });

  it("issues no third live Real account, and says so before the pass is asked for", async () => {
    const u = await user();
    const funded = [];
    for (let i = 0; i < 2; i++) {
      const { account } = await buy(u.id);
      const [f] = await db
        .insert(tradingAccounts)
        .values({ userId: u.id, orderId: account.orderId, planId: plan.id, phase: "funded", status: i ? "awaiting_credentials" : "active", platform: "گرین تریدر", startingBalance: 5_000 })
        .returning();
      funded.push(f);
    }
    const { account } = await buy(u.id);
    const [p2] = await db
      .insert(tradingAccounts)
      .values({ userId: u.id, orderId: account.orderId, planId: plan.id, phase: "phase2", status: "active", login: `9${seq}03`, platform: "گرین تریدر", startingBalance: 5_000 })
      .returning();

    const options = await ticketAccountOptions(db, u.id);
    expect(options.phase2_passed.find((o) => o.id === p2.id)?.blockedReason).toMatch(/۲ حساب واقعی فعال دارید/);
    await expect(markPassed(db, { accountId: p2.id, adminId: admin.id })).rejects.toThrow(/حداکثر ۲ حساب واقعی فعال/);
    const [still] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, p2.id));
    expect(still.status).toBe("active");

    await db.update(tradingAccounts).set({ status: "failed" }).where(eq(tradingAccounts.id, funded[0].id));
    expect((await ticketAccountOptions(db, u.id)).phase2_passed.find((o) => o.id === p2.id)?.blockedReason ?? "").not.toMatch(/حساب واقعی فعال/);
    const real = await markPassed(db, { accountId: p2.id, adminId: admin.id });
    expect(real.phase).toBe("funded");
  });

  it("is written in the rules, with the new prohibitions", () => {
    const ids = DEFAULT_RULE_ITEMS.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(["h-accounts", "r-accounts", "r-third-party", "r-identity", "r-gambling", "r-bot", "r-penalty"]));
    const text = (id: string) => plainRuleText((DEFAULT_RULE_ITEMS.find((i) => i.id === id) as { text: string }).text);
    expect(text("r-accounts")).toMatch(/۲ حساب واقعی.*۴ حساب/);
    expect(ids.slice(ids.indexOf("r-abuse"), ids.indexOf("r-abuse") + 6)).toEqual(["r-abuse", "r-third-party", "r-identity", "r-gambling", "r-bot", "r-penalty"]);
  });
});
