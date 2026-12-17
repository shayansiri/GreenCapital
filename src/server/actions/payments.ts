"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { orders } from "@/server/db/schema";
import { requireUser } from "@/server/auth/session";
import { cancelPayment, finishPayment, paidOrderPath } from "@/server/services/orders";
import { allow } from "@/server/rate-limit";
import { isDomainError } from "@/lib/errors";

export type PaymentStatus =
  | { paid: true; next: string }
  | { paid: false; state: "pending" | "expired" | "failed" | "error"; message: string };

export async function checkPaymentAction(orderId: string): Promise<PaymentStatus> {
  const user = await requireUser();
  const [order] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);
  if (!order) return { paid: false, state: "error", message: "سفارش پیدا نشد." };
  if (!(await allow(`paycheck:${user.id}`, 40, 60_000))) return { paid: false, state: "pending", message: "پرداخت هنوز تأیید نشده است." };
  try {
    const result = await finishPayment(db, order.id);
    if (result.paid) return { paid: true, next: await paidOrderPath(db, order.id) };
    return { paid: false, state: result.state, message: result.message };
  } catch (e) {
    if (isDomainError(e)) return { paid: false, state: "error", message: e.message };
    throw e;
  }
}

export async function cancelPaymentAction(orderId: string): Promise<PaymentStatus> {
  const user = await requireUser();
  try {
    const result = await cancelPayment(db, { orderId, userId: user.id });
    if (result.paid) return { paid: true, next: await paidOrderPath(db, orderId) };
    return { paid: false, state: result.state, message: result.message };
  } catch (e) {
    if (isDomainError(e)) return { paid: false, state: "error", message: e.message };
    throw e;
  }
}
