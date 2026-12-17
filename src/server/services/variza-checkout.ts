import { eq } from "drizzle-orm";
import { orders, varizaLinks } from "@/server/db/schema";
import type { Executor } from "@/server/db";
import { DomainError } from "@/lib/errors";
import { varizaToman, VARIZA_MIN_TOMAN } from "@/lib/variza-price";
import { isLocalAddress } from "@/server/tetraminator";
import { varizaCreateLink, type VarizaConfig, type VarizaLinkRequest } from "@/server/variza";
import { failOrder } from "./orders";
import type { SiteSettings } from "./site-settings";
import { varizaCredentials } from "./variza-settings";

export async function startVariza(ex: Executor, order: typeof orders.$inferSelect, settings: SiteSettings, input: { origin?: string; description: string }, opts: Partial<VarizaConfig> = {}) {
  const fail = async (message: string): Promise<never> => {
    await failOrder(ex, order.id);
    throw new DomainError(message);
  };
  const keys = varizaCredentials(settings);
  if (!keys) return fail("کارت به کارت فعال نیست.");
  const origin = input.origin?.replace(/\/$/, "") ?? "";
  if (!origin.startsWith("https://") || isLocalAddress(origin)) return fail("آدرس سایت یک آدرس https عمومی نیست.");
  const toman = varizaToman(order.amountCents, keys.tomanPerUsd, keys.markupPct);
  if (toman < VARIZA_MIN_TOMAN) return fail("مبلغ کمتر از حداقل کارت به کارت است.");
  const request: VarizaLinkRequest = {
    amount: toman,
    return_url: `${origin}/dashboard/payments/${order.id}`,
    title: `${input.description} · ${order.id.slice(0, 8).toUpperCase()}`.slice(0, 255),
    expires_in: keys.expiresIn,
    ...(keys.card ? { card_last_4: keys.card } : {}),
  };
  await ex.insert(varizaLinks).values({ orderId: order.id, status: "creating", amountToman: toman, returnUrl: request.return_url, title: request.title, expiresIn: request.expires_in, request: JSON.stringify(request) });
  const link = await varizaCreateLink({ apiKey: keys.apiKey, ...opts }, request);
  const update = (set: Partial<typeof varizaLinks.$inferInsert>) => ex.update(varizaLinks).set(set).where(eq(varizaLinks.orderId, order.id));
  if (link.kind === "rejected") {
    await update({ status: "failed", reason: link.reason });
    return fail(`پرداخت کارت به کارت آماده نشد (${link.reason}).`);
  }
  if (link.kind === "unknown") {
    await update({ status: "creation_unknown", reason: link.reason });
    console.warn(`[variza] link creation unknown for order ${order.id}`);
    const [saved] = await ex.update(orders).set({ gatewayAmountRial: toman * 10 }).where(eq(orders.id, order.id)).returning();
    return { kind: "redirect" as const, order: saved, url: request.return_url };
  }
  await update({ status: "open", slug: link.slug, payUrl: link.payUrl, expiresAt: new Date(link.expiresAt) });
  const [saved] = await ex.update(orders).set({ gatewayRef: link.slug, gatewayUrl: link.payUrl, gatewayAmountRial: toman * 10 }).where(eq(orders.id, order.id)).returning();
  return { kind: "redirect" as const, order: saved, url: link.payUrl };
}
