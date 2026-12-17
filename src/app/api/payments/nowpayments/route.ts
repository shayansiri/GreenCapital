import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { orders } from "@/server/db/schema";
import { NOWPAYMENTS_MAX_BODY, describeRejectedNotification, validNowId, verifyNowpaymentsSignature } from "@/server/nowpayments";
import { finishNowPaymentsPayment } from "@/server/services/orders";
import { getSiteSettings, nowpaymentsCredentials } from "@/server/services/site-settings";

let lastRejectLog = 0;

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > NOWPAYMENTS_MAX_BODY) return Response.json({ ok: false, error: "body too large" }, { status: 413 });
  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > NOWPAYMENTS_MAX_BODY) return Response.json({ ok: false, error: "body too large" }, { status: 413 });

  const keys = nowpaymentsCredentials(await getSiteSettings(db), { evenIfOff: true });
  if (!keys) return Response.json({ ok: false, error: "gateway not configured" }, { status: 503 });
  const signed = verifyNowpaymentsSignature(raw, req.headers.get("x-nowpayments-sig"), keys.ipnSecret);
  if (!signed.ok) {
    if (Date.now() - lastRejectLog > 10_000) {
      lastRejectLog = Date.now();
      console.error("[nowpayments] notification turned away (403):", describeRejectedNotification(raw, req.headers.get("x-nowpayments-sig"), keys.ipnSecret));
    }
    return Response.json({ ok: false, error: "invalid signature" }, { status: 403 });
  }

  const orderId = typeof signed.body.order_id === "string" ? signed.body.order_id.slice(0, 100) : "";
  const paymentId = validNowId(signed.body.payment_id);
  try {
    const [order] = orderId ? await db.select({ id: orders.id }).from(orders).where(and(eq(orders.id, orderId), eq(orders.paymentMethod, "nowpayments"))).limit(1) : [];
    if (!order || !paymentId) return Response.json({ ok: true, ignored: true });
    const result = await finishNowPaymentsPayment(db, order.id, { paymentId });
    if (!result.paid && result.state === "error" && result.retry) return Response.json({ ok: false, error: "temporary error" }, { status: 500 });
    return Response.json(result.paid ? { ok: true, paid: true } : { ok: true, paid: false, state: result.state });
  } catch (e) {
    console.error("[nowpayments] could not handle a notification", orderId, e);
    return Response.json({ ok: false, error: "temporary error" }, { status: 500 });
  }
}

export async function GET() {
  return Response.json({ ok: true });
}
