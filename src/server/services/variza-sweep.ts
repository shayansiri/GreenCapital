import { and, eq, inArray, lt } from "drizzle-orm";
import { orders, varizaDeliveries, varizaLinks } from "@/server/db/schema";
import type { Executor } from "@/server/db";
import { logActivity } from "./activity";
import { failOrder } from "./orders";
import { processVarizaDelivery } from "./variza";

const MINUTE = 60_000;
const GRACE = 15 * MINUTE;

export async function sweepVariza(ex: Executor, now = new Date()) {
  const open = await ex.select().from(varizaDeliveries).where(and(inArray(varizaDeliveries.status, ["pending", "processing", "failed"]), lt(varizaDeliveries.attempts, 10)));
  for (const d of open) {
    if (now.getTime() - +d.updatedAt >= d.attempts * MINUTE) await processVarizaDelivery(ex, d.id);
  }

  await ex.update(varizaLinks).set({ status: "creation_unknown", reason: "interrupted" })
    .where(and(eq(varizaLinks.status, "creating"), lt(varizaLinks.createdAt, new Date(+now - 5 * MINUTE))));

  const late = await ex.select({ orderId: varizaLinks.orderId, slug: varizaLinks.slug }).from(varizaLinks)
    .innerJoin(orders, eq(orders.id, varizaLinks.orderId))
    .where(and(eq(orders.status, "pending"), eq(varizaLinks.status, "open"), lt(varizaLinks.expiresAt, new Date(+now - GRACE))));
  for (const link of late) {
    const waiting = await ex.select({ id: varizaDeliveries.id }).from(varizaDeliveries)
      .where(and(eq(varizaDeliveries.slug, link.slug!), inArray(varizaDeliveries.status, ["pending", "processing", "failed"]))).limit(1);
    if (waiting.length) continue;
    if (await failOrder(ex, link.orderId)) {
      await logActivity(ex, { actorId: null, action: "order.variza_expired", entityType: "order", entityId: link.orderId, summary: "مهلت پرداخت کارت به کارت تمام شد؛ سفارش لغو شد" });
    }
  }
}
