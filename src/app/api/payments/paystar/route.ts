import { db } from "@/server/db";
import { finishPaystarPayment, type PaystarReturn } from "@/server/services/orders";
import { siteOrigin } from "@/server/request";

async function back(fields: PaystarReturn) {
  const origin = await siteOrigin();
  let to: string;
  try {
    const result = await finishPaystarPayment(db, fields);
    if (result.tournamentId) {
      const page = `/dashboard/tournaments/${encodeURIComponent(result.tournamentId)}`;
      to = result.ok ? `${page}?joined=1` : `${page}?payment=failed&message=${encodeURIComponent(result.message)}`;
    } else {
      to = result.ok
        ? `/dashboard?purchased=${encodeURIComponent(result.orderId)}`
        : `/dashboard/new-challenge?payment=failed&message=${encodeURIComponent(result.message)}`;
    }
  } catch (e) {
    console.error("[paystar] could not finish a payment", fields.order_id, e);
    const message = (e as Error).message || "خطا در تأیید پرداخت";
    to = `/dashboard/new-challenge?payment=failed&message=${encodeURIComponent(`${message} اگر مبلغ کسر شده، با پشتیبانی تماس بگیرید.`)}`;
  }
  return Response.redirect(new URL(to, origin), 303);
}

const pick = (get: (k: string) => string | null | undefined): PaystarReturn => ({
  status: get("status") ?? undefined,
  order_id: get("order_id") ?? undefined,
  ref_num: get("ref_num") ?? undefined,
  card_number: get("card_number") ?? undefined,
  tracking_code: get("tracking_code") ?? undefined,
});

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return back(pick((k) => q.get(k)));
}

export async function POST(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return back(pick((k) => (body[k] == null ? null : String(body[k]))));
  }
  const form = await req.formData().catch(() => null);
  return back(pick((k) => {
    const v = form?.get(k);
    return typeof v === "string" ? v : null;
  }));
}
