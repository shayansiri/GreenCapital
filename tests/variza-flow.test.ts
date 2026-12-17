import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, orders, plans, tradingAccounts, users, varizaDeliveries, varizaLinks } from "@/server/db/schema";
import { cancelPayment } from "@/server/services/orders";
import { receiveVarizaDelivery } from "@/server/services/variza";
import { startVariza } from "@/server/services/variza-checkout";
import { sweepVariza } from "@/server/services/variza-sweep";
import { DEFAULT_SETTINGS } from "@/server/services/site-settings";

process.env.VARIZA_API_KEY = "k";
process.env.VARIZA_WEBHOOK_SECRET = "s";
const settings = { ...DEFAULT_SETTINGS, payments: { ...DEFAULT_SETTINGS.payments, tomanPerUsd: 85000 }, variza: { enabled: true, apiKeyEnc: null, secretEnc: null, markupPct: 12.5, expiresIn: "1h" as const, card: "" } };
const input = { origin: "https://shop.example.com", description: "d" };
let n = 0;

async function order() {
  n++;
  const [user] = await db.insert(users).values({ name: `f${n}`, email: `f${n}@variza.test`, passwordHash: "x" }).returning();
  const [plan] = await db.insert(plans).values({ name: "p", accountSize: 10_000, priceCents: 4900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 }).returning();
  const [o] = await db.insert(orders).values({ userId: user.id, planId: plan.id, amountCents: 4900, paymentMethod: "variza", termsVersion: "1", termsAcceptedAt: new Date(), rulesSnapshot: "{}" }).returning();
  return o;
}
const link = async (id: string) => (await db.select().from(varizaLinks).where(eq(varizaLinks.orderId, id)))[0];
const status = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0].status;
const answer = (code: number) => async (_: string, init: RequestInit) => {
  const { amount } = JSON.parse(String(init.body));
  return Response.json({ slug: `flow${n}`, pay_url: "https://variza.ir/p/x", expires_at: new Date(Date.now() + 3_600_000).toISOString(), amount }, { status: code });
};

async function checkout(code = 201) {
  const o = await order();
  await startVariza(db, o, settings, input, { fetchImpl: answer(code) });
  const { slug, amountToman } = await link(o.id);
  const cancel = (userId = o.userId) => cancelPayment(db, { orderId: o.id, userId });
  const body = JSON.stringify({ event: "payment.paid", status: "paid", slug, base_amount: amountToman, amount: amountToman });
  return { id: o.id, slug, cancel, body };
}

describe("Variza cancellation", () => {
  it("rejects another payer, then lets the owner cancel repeatedly and audits a late payment", async () => {
    const { id, cancel, body } = await checkout();
    await expect(cancel((await order()).userId)).rejects.toThrow();
    expect(await status(id)).toBe("pending");
    await expect(cancel()).resolves.toMatchObject({ paid: false, state: "failed" });
    expect(await status(id)).toBe("failed");
    await expect(cancel()).resolves.toMatchObject({ paid: false, state: "failed" });

    await receiveVarizaDelivery(db, "late", body);
    expect(await status(id)).toBe("failed");
    expect((await link(id)).status).toBe("paid");
    expect(await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, id))).toHaveLength(0);
    expect(await db.select().from(activity).where(eq(activity.entityId, id))).toContainEqual(
      expect.objectContaining({ action: "order.paid_after_cancel" }),
    );
  });

  it("returns paid if the payment completed first", async () => {
    const { id, cancel, body } = await checkout();
    await receiveVarizaDelivery(db, "first", body);
    await expect(cancel()).resolves.toMatchObject({ paid: true });
    expect(await status(id)).toBe("paid");
  });

  it("leaves an unknown creation outcome pending", async () => {
    const { id, cancel } = await checkout(500);
    expect((await link(id)).status).toBe("creation_unknown");
    await expect(cancel()).resolves.toMatchObject({ paid: false, state: "error" });
    expect(await status(id)).toBe("pending");
  });

  it("does not cancel while a paid webhook is queued", async () => {
    const { id, slug, cancel, body } = await checkout();
    await db.insert(varizaDeliveries).values({ id: "queued", event: "payment.paid", slug, body });
    await expect(cancel()).resolves.toMatchObject({ paid: false, state: "error" });
    expect(await status(id)).toBe("pending");
  });

  it("preserves the pending order for review after an amount mismatch", async () => {
    const { id, cancel, body } = await checkout();
    await receiveVarizaDelivery(db, "mismatch", JSON.stringify({ ...JSON.parse(body), amount: 1 }));
    await expect(cancel()).resolves.toMatchObject({ paid: false, state: "error" });
    expect(await status(id)).toBe("pending");
  });
});

describe("Variza purchase", () => {
  it("opens a link with the marked-up amount, then cancels only after time and grace", async () => {
    const o = await order();
    const r = await startVariza(db, o, settings, input, { fetchImpl: answer(201) });
    expect(r.url).toBe("https://variza.ir/p/x");
    expect(await link(o.id)).toMatchObject({ status: "open", amountToman: 4685625 });
    await sweepVariza(db, new Date(Date.now() + 70 * 60_000));
    expect(await status(o.id)).toBe("pending");
    await sweepVariza(db, new Date(Date.now() + 80 * 60_000));
    expect(await status(o.id)).toBe("failed");
  });
  it("fails the order when refused, and never auto-cancels an unknown outcome", async () => {
    const a = await order();
    await expect(startVariza(db, a, settings, input, { fetchImpl: answer(422) })).rejects.toThrow();
    expect(await status(a.id)).toBe("failed");
    const b = await order();
    await startVariza(db, b, settings, input, { fetchImpl: answer(500) });
    await sweepVariza(db, new Date(Date.now() + 86_400_000));
    expect([await status(b.id), (await link(b.id)).status]).toEqual(["pending", "creation_unknown"]);
  });
});
