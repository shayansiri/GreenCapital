import { db } from "@/server/db";
import { finishTetraminatorPayment, tetraminatorCallbackValid } from "@/server/services/orders";

async function handle(req: Request) {
  const q = new URL(req.url).searchParams;
  const orderId = q.get("order_id") ?? "";
  const sig = q.get("sig") ?? "";
  if (!orderId || !sig || !tetraminatorCallbackValid(orderId, sig)) return Response.json({ ok: false, error: "invalid callback" }, { status: 403 });
  try {
    const result = await finishTetraminatorPayment(db, orderId);
    return Response.json(result.paid ? { ok: true, paid: true } : { ok: true, paid: false, state: result.state });
  } catch (e) {
    console.error("[tetraminator] could not finish a payment", orderId, e);
    return Response.json({ ok: false, error: "temporary error" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
