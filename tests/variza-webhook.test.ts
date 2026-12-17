import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, orders, plans, tradingAccounts, users, varizaLinks } from "@/server/db/schema";
import { POST } from "@/app/api/payments/variza/route";

process.env.VARIZA_WEBHOOK_SECRET = "s";
let n = 0;

async function order(status: "pending" | "failed" = "pending") {
  n++;
  const [user] = await db.insert(users).values({ name: `v${n}`, email: `v${n}@variza.test`, passwordHash: "x" }).returning();
  const [plan] = await db
    .insert(plans)
    .values({ name: "p", accountSize: 10_000, priceCents: 4900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
    .returning();
  const [o] = await db.insert(orders).values({ userId: user.id, planId: plan.id, amountCents: 4900, status, paymentMethod: "variza", termsVersion: "1", termsAcceptedAt: new Date(), rulesSnapshot: "{}" }).returning();
  await db.insert(varizaLinks).values({ orderId: o.id, status: "open", amountToman: 1000000, returnUrl: "u", title: "t", expiresIn: "1h", request: "{}", slug: `s${n}` });
  return { id: o.id, slug: `s${n}` };
}
const hook = (slug: string, delivery: string, extra: object = {}, secret = "s") => {
  const body = JSON.stringify({ event: "payment.paid", status: "paid", slug, base_amount: 1000000, amount: 1000007, attempt_code: "A1", ...extra });
  const sig = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  return POST(new Request("http://x", { method: "POST", body, headers: { "x-webhook-signature": sig, "x-delivery-id": delivery } }));
};
const state = async (id: string) => ({
  status: (await db.select().from(orders).where(eq(orders.id, id)))[0].status,
  accounts: (await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, id))).length,
  log: (await db.select().from(activity).where(eq(activity.entityId, id))).map((a) => a.action),
});

describe("Variza webhook", () => {
  it("delivers one account, however often it is sent", async () => {
    const o = await order();
    const answers = await Promise.all([hook(o.slug, "d1"), hook(o.slug, "d1"), hook(o.slug, "d2")]);
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(await state(o.id)).toMatchObject({ status: "paid", accounts: 1 });
  });
  it("changes nothing on a wrong signature or amount", async () => {
    const o = await order();
    expect((await hook(o.slug, "d3", {}, "bad")).status).toBe(401);
    await hook(o.slug, "d4", { base_amount: 999 });
    await hook(o.slug, "d5", { amount: 999 });
    expect(await state(o.id)).toMatchObject({ status: "pending", accounts: 0 });
  });
  it("does not deliver a cancelled order, but records it", async () => {
    const o = await order("failed");
    await hook(o.slug, "d6");
    const s = await state(o.id);
    expect([s.status, s.accounts]).toEqual(["failed", 0]);
    expect(s.log).toContain("order.paid_after_cancel");
  });
});
