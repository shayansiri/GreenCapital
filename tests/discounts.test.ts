import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, discountCodes, orders, plans, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import {
  createDiscountCode,
  deleteDiscountCode,
  findUsableCode,
  listDiscountCodes,
  reserveUse,
  setDiscountActive,
  updateDiscountCode,
} from "@/server/services/discounts";
import { discountFor } from "@/lib/discount";

let seq = 0;
async function makeUser(role: "user" | "admin" = "user") {
  seq++;
  const [u] = await db.insert(users).values({ name: `u${seq}`, email: `u${seq}@discount.test`, passwordHash: "x", role }).returning();
  return u;
}
async function makePlan(priceCents = 49_900, accountSize = 100_000) {
  const [p] = await db
    .insert(plans)
    .values({ name: "چالش", accountSize, priceCents, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
    .returning();
  return p;
}
const buy = (userId: string, planId: string, discountCode?: string) =>
  purchaseChallenge(db, { userId, planId, acceptTerms: true, paymentMethod: "usdt_trc20", discountCode });

describe("discount codes", () => {
  it("take a percentage off, as often as a trader likes, up to the use limit", async () => {
    const admin = await makeUser("admin");
    const plan = await makePlan();
    const code = await createDiscountCode(db, admin.id, { code: "save20", kind: "percent", value: 20, maxUses: 3, validDays: 30, note: "یلدا" });
    expect(code.code).toBe("SAVE20");

    const [a, b] = [await makeUser(), await makeUser()];
    const { order } = await buy(a.id, plan.id, " save۲۰ ".replace("۲۰", "20"));
    expect(order).toMatchObject({ status: "paid", amountCents: 39_920, listPriceCents: 49_900, discountCents: 9_980, discountCode: "SAVE20" });

    await expect(buy(a.id, plan.id, "SAVE20")).resolves.toMatchObject({ order: { discountCents: 9_980 } });
    await buy(b.id, plan.id, "SAVE20");
    await expect(buy(a.id, plan.id, "SAVE20")).rejects.toThrow("ظرفیت");
    const [row] = await db.select().from(discountCodes).where(eq(discountCodes.id, code.id));
    expect(row.usedCount).toBe(3);
    const listed = (await listDiscountCodes(db)).find((x) => x.id === code.id)!;
    expect(listed).toMatchObject({ paidOrders: 3, savedCents: 29_940 });
  });

  it("can be edited: text, amount, limit, expiry, plans, note and switch", async () => {
    const admin = await makeUser("admin");
    const [small, big] = [await makePlan(4_900, 5_000), await makePlan(9_900, 10_000)];
    const code = await createDiscountCode(db, admin.id, { code: "EDITME", kind: "percent", value: 10, maxUses: 5, validDays: 10, note: "قدیمی" });
    const u = await makeUser();
    await buy(u.id, small.id, "EDITME");
    await buy(u.id, small.id, "EDITME");

    const now = new Date();
    const edited = await updateDiscountCode(
      db,
      admin.id,
      code.id,
      { code: "new-code", kind: "fixed", value: 12.5, maxUses: 4, validDays: 3, note: " جدید ", planIds: [big.id], isActive: true },
      now,
    );
    expect(edited).toMatchObject({ code: "NEW-CODE", kind: "fixed", value: 1_250, maxUses: 4, usedCount: 2, note: "جدید", planIds: JSON.stringify([big.id]) });
    expect(+edited.expiresAt!).toBe(+now + 3 * 86_400_000);
    await expect(findUsableCode(db, "EDITME")).rejects.toThrow("معتبر نیست");
    await expect(buy(u.id, small.id, "NEW-CODE")).rejects.toThrow("فقط برای");
    const { order } = await buy(u.id, big.id, "new-code");
    expect(order).toMatchObject({ discountCents: 1_250, discountCode: "NEW-CODE" });
    const past = await db.select().from(orders).where(eq(orders.discountCodeId, code.id));
    expect(past.filter((o) => o.discountCode === "EDITME").map((o) => o.discountCents)).toEqual([490, 490]);
    const [log] = await db.select().from(activity).where(eq(activity.action, "discount.updated"));
    expect(log.summary).toContain("EDITME ← NEW-CODE");

    const same = { code: "NEW-CODE", kind: "fixed" as const, value: 12.5, maxUses: 4, note: null, planIds: null, isActive: true };
    expect(+(await updateDiscountCode(db, admin.id, code.id, same)).expiresAt!).toBe(+edited.expiresAt!);
    expect((await updateDiscountCode(db, admin.id, code.id, { ...same, validDays: null })).expiresAt).toBeNull();
    await expect(updateDiscountCode(db, admin.id, code.id, { ...same, maxUses: 2 })).rejects.toThrow("کمتر از آن");
    const off = await updateDiscountCode(db, admin.id, code.id, { ...same, maxUses: null, isActive: false });
    expect(off).toMatchObject({ maxUses: null, isActive: false, planIds: null });
    await expect(findUsableCode(db, "NEW-CODE")).rejects.toThrow("معتبر نیست");

    await createDiscountCode(db, admin.id, { code: "TAKEN", kind: "percent", value: 5, maxUses: null, validDays: null, note: null });
    await expect(updateDiscountCode(db, admin.id, code.id, { ...same, code: "taken" })).rejects.toThrow("قبلاً");
    await expect(updateDiscountCode(db, admin.id, code.id, { ...same, kind: "percent", value: 120 })).rejects.toThrow("درصد");
    await expect(updateDiscountCode(db, admin.id, "nope", same)).rejects.toThrow("پیدا نشد");
  });

  it("can be deleted; past orders keep its name and discount", async () => {
    const admin = await makeUser("admin");
    const plan = await makePlan(10_000, 10_000);
    const code = await createDiscountCode(db, admin.id, { code: "BYEBYE", kind: "percent", value: 50, maxUses: null, validDays: null, note: null });
    const u = await makeUser();
    const { order } = await buy(u.id, plan.id, "BYEBYE");

    await deleteDiscountCode(db, admin.id, code.id);
    expect(await db.select().from(discountCodes).where(eq(discountCodes.id, code.id))).toHaveLength(0);
    const [kept] = await db.select().from(orders).where(eq(orders.id, order.id));
    expect(kept).toMatchObject({ discountCodeId: null, discountCode: "BYEBYE", discountCents: 5_000, amountCents: 5_000 });
    await expect(findUsableCode(db, "BYEBYE")).rejects.toThrow("معتبر نیست");
    await expect(deleteDiscountCode(db, admin.id, code.id)).rejects.toThrow("پیدا نشد");
    await expect(createDiscountCode(db, admin.id, { code: "BYEBYE", kind: "percent", value: 5, maxUses: null, validDays: null, note: null })).resolves.toBeTruthy();
  });

  it("never discount more than the price; a free order is paid without a charge", async () => {
    const admin = await makeUser("admin");
    const plan = await makePlan(8_900);
    await createDiscountCode(db, admin.id, { code: "FREE100", kind: "fixed", value: 500, maxUses: null, validDays: null, note: null });
    const u = await makeUser();
    const { order, account } = await buy(u.id, plan.id, "free100");
    expect(order).toMatchObject({ status: "paid", amountCents: 0, discountCents: 8_900 });
    expect(order.paymentRef).toMatch(/^FREE-/);
    expect(account.status).toBe("awaiting_credentials");
    expect(discountFor({ kind: "percent", value: 15 }, 29_900)).toBe(4_485);
  });

  it("can be limited to chosen plans", async () => {
    const admin = await makeUser("admin");
    const [small, mid, big] = [await makePlan(2_900, 3_000), await makePlan(4_900, 5_000), await makePlan(9_900, 10_000)];
    const code = await createDiscountCode(db, admin.id, {
      code: "SMALL30",
      kind: "percent",
      value: 30,
      maxUses: null,
      validDays: null,
      note: null,
      planIds: [mid.id, small.id, mid.id],
    });
    expect(JSON.parse(code.planIds!)).toEqual([mid.id, small.id].sort());
    const listed = (await listDiscountCodes(db)).find((x) => x.id === code.id)!;
    expect(listed.planSizes).toEqual([3_000, 5_000]);

    const u = await makeUser();
    await expect(findUsableCode(db, "SMALL30", new Date(), big.id)).rejects.toThrow("فقط برای چالش‌های ۳ هزار دلار و ۵ هزار دلار");
    await expect(buy(u.id, big.id, "SMALL30")).rejects.toThrow("فقط برای");
    const { order } = await buy(u.id, mid.id, "SMALL30");
    expect(order).toMatchObject({ amountCents: 3_430, discountCents: 1_470 });
    const [row] = await db.select().from(discountCodes).where(eq(discountCodes.id, code.id));
    expect(row.usedCount).toBe(1);

    const all = await createDiscountCode(db, admin.id, { code: "ALLPLANS", kind: "percent", value: 5, maxUses: null, validDays: null, note: null, planIds: [] });
    expect(all.planIds).toBeNull();
    await expect(findUsableCode(db, "ALLPLANS", new Date(), big.id)).resolves.toMatchObject({ code: "ALLPLANS" });
    await expect(
      createDiscountCode(db, admin.id, { code: "GHOST", kind: "percent", value: 5, maxUses: null, validDays: null, note: null, planIds: ["nope"] }),
    ).rejects.toThrow("پیدا نشد");
  });

  it("refuse expired, switched-off and unknown codes, and bad definitions", async () => {
    const admin = await makeUser("admin");
    const old = new Date(Date.now() - 3 * 86_400_000);
    await createDiscountCode(db, admin.id, { code: "OLD", kind: "percent", value: 10, maxUses: null, validDays: 1, note: null }, old);
    await expect(findUsableCode(db, "old")).rejects.toThrow("مهلت");

    const off = await createDiscountCode(db, admin.id, { code: "PAUSED", kind: "percent", value: 10, maxUses: null, validDays: null, note: null });
    await setDiscountActive(db, admin.id, off.id, false);
    await expect(findUsableCode(db, "PAUSED")).rejects.toThrow("معتبر نیست");
    await expect(findUsableCode(db, "NOPE")).rejects.toThrow("معتبر نیست");
    await expect(findUsableCode(db, "")).rejects.toThrow("معتبر نیست");

    const bad = { kind: "percent" as const, maxUses: null, validDays: null, note: null };
    await expect(createDiscountCode(db, admin.id, { ...bad, code: "A", value: 10 })).rejects.toThrow("۳ تا ۲۴");
    await expect(createDiscountCode(db, admin.id, { ...bad, code: "BIG", value: 150 })).rejects.toThrow("درصد");
    await expect(createDiscountCode(db, admin.id, { ...bad, code: "OLD", value: 10 })).rejects.toThrow("قبلاً");
  });

  it("let only one order take the last use", async () => {
    const admin = await makeUser("admin");
    const code = await createDiscountCode(db, admin.id, { code: "LAST1", kind: "percent", value: 10, maxUses: 1, validDays: null, note: null });
    const results = await Promise.allSettled([reserveUse(db, code.id), reserveUse(db, code.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});
