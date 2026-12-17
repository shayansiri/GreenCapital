import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { orders, varizaDeliveries, varizaLinks } from "@/server/db/schema";
import type { Executor } from "@/server/db";
import { DomainError } from "@/lib/errors";
import { logActivity } from "./activity";
import { completeOrder } from "./orders";

type Hook = { event?: unknown; status?: unknown; slug?: unknown; base_amount?: unknown; amount?: unknown; attempt_code?: unknown };
const parse = (body: string): Hook => {
  try {
    const v: unknown = JSON.parse(body);
    return v && typeof v === "object" ? (v as Hook) : {};
  } catch {
    return {};
  }
};

export async function receiveVarizaDelivery(ex: Executor, id: string, body: string) {
  const h = parse(body);
  await ex.insert(varizaDeliveries).values({ id, body, event: String(h.event ?? ""), slug: typeof h.slug === "string" ? h.slug : null }).onConflictDoNothing();
  try {
    await processVarizaDelivery(ex, id);
  } catch (e) {
    console.error(`[variza] delivery ${id} is stored but not processed`, e instanceof Error ? e.message : e);
  }
}

export async function processVarizaDelivery(ex: Executor, id: string) {
  const d = varizaDeliveries;
  const stale = new Date(Date.now() - 5 * 60_000);
  const [row] = await ex
    .update(d)
    .set({ status: "processing", attempts: sql`${d.attempts} + 1`, updatedAt: new Date() })
    .where(and(eq(d.id, id), or(inArray(d.status, ["pending", "failed"]), and(eq(d.status, "processing"), lt(d.updatedAt, stale)))))
    .returning();
  if (!row) return;
  const finish = (status: "processed" | "ignored" | "failed", reason: string | null, orderId: string | null = null) =>
    ex.update(d).set({ status, reason, orderId, updatedAt: new Date() }).where(eq(d.id, id));
  try {
    const h = parse(row.body);
    if (h.event !== "payment.paid" || h.status !== "paid") return void (await finish("ignored", "other event"));
    const [link] = row.slug ? await ex.select().from(varizaLinks).where(eq(varizaLinks.slug, row.slug)) : [];
    if (!link) return void (await finish("ignored", "unknown slug"));
    const [order] = await ex.select().from(orders).where(eq(orders.id, link.orderId));
    if (!order || order.paymentMethod !== "variza") return void (await finish("ignored", "not a Variza order"));
    const note = (action: string, summary: string) => logActivity(ex, { actorId: null, action, entityType: "order", entityId: order.id, summary });
    const base = Number(h.base_amount);
    const paid = Number(h.amount);
    const code = typeof h.attempt_code === "string" && h.attempt_code ? h.attempt_code : row.slug!;
    if (base !== link.amountToman || !(paid >= base)) {
      await note("order.amount_mismatch", `مبلغ واریزا (${base} تومان) با سفارش (${link.amountToman} تومان) نمی‌خواند`);
      return void (await finish("processed", "amount mismatch", order.id));
    }
    const record = () => ex.update(varizaLinks).set({ status: "paid", paidAmount: paid, attemptCode: code, paidAt: new Date() }).where(eq(varizaLinks.orderId, order.id));
    if (order.status === "pending") {
      try {
        await completeOrder(ex, order.id, { reference: code });
      } catch (e) {
        if (!(e instanceof DomainError)) throw e;
        await record();
        await note("order.paid_not_delivered", `پرداخت واریزا رسید ولی سفارش تحویل نشد: ${e.message}`);
        return void (await finish("processed", "not delivered", order.id));
      }
      await record();
    } else if (order.status === "paid") {
      if (order.paymentRef !== code) await note("order.extra_payment", `پرداخت دوباره کارت به کارت با کد ${code}؛ بررسی یا بازپرداخت شود`);
      else await record();
    } else {
      await record();
      await note("order.paid_after_cancel", `پرداخت کارت به کارت برای سفارش بسته‌شده رسید (کد ${code})`);
    }
    await finish("processed", null, order.id);
  } catch (e) {
    await finish("failed", e instanceof Error ? e.message.slice(0, 200) : "error");
  }
}
