import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { varizaDeliveries, varizaLinks } from "@/server/db/schema";
import { activity, orders, plans, tournamentEntries, tournaments, tradingAccounts, users, type Order, type TradingAccount } from "@/server/db/schema";
import { DomainError, isDomainError } from "@/lib/errors";
import { snapshotFromPlan, type RulesSnapshot } from "@/lib/rules";
import { CRYPTO_GATEWAY_LABEL, PAYMENT_METHODS, RIAL_GATEWAY_LABEL } from "@/config/business";
import { demoProvider } from "@/server/payments";
import { paystarCreate, paystarVerify, type PayStarConfig } from "@/server/paystar";
import { isLocalAddress, TETRAMINATOR_PAY_MINUTES, tetraminatorCreate, tetraminatorInquiry, tetraminatorPayPage, type TetraminatorConfig } from "@/server/tetraminator";
import { nowpaymentsCreateInvoice, nowpaymentsPayment, validNowId, type NowPayment, type NowPaymentsConfig } from "@/server/nowpayments";
import { checkSignedValue, signValue } from "@/server/crypto";
import { startVariza } from "./variza-checkout";
import { VARIZA_LABEL, varizaCredentials } from "./variza-settings";
import { getSiteSettings, nowpaymentsCredentials, paystarCredentials, tetraminatorCredentials, type NowPaymentsCredentials, type SiteSettings } from "./site-settings";
import { afterPurchase } from "./referrals";
import { deliverAutomatically } from "./accounts";
import { openTournamentAccount, TOURNAMENT_PLAN_ID } from "./tournament-accounts";
import { logActivity } from "./activity";
import { assertCanBuyChallenge } from "./account-limits";
import { assertCanBuyTarget } from "./target";
import { getRuleSet } from "./site-rules";
import { codePlanIds, discountFor, findUsableCode, releaseUse, reserveUse } from "./discounts";
import { faNum, sizeLabel } from "@/lib/format";

export type PurchaseInput = {
  userId: string;
  planId: string;
  acceptTerms: boolean;
  paymentMethod: string;
  ip?: string | null;
  discountCode?: string | null;
  origin?: string;
  termsVersion?: string | null;
};

export type PaymentOption = { id: string; label: string; kind: "demo" | "paystar" | "tetraminator" | "nowpayments" | "variza" };

export function paymentOptions(settings: SiteSettings): PaymentOption[] {
  const out: PaymentOption[] = [];
  const paystar = paystarCredentials(settings) !== null;
  const tetraminator = tetraminatorCredentials(settings) !== null;
  const both = paystar && tetraminator;
  if (paystar) out.push({ id: "paystar", label: both ? `${RIAL_GATEWAY_LABEL} ۱` : RIAL_GATEWAY_LABEL, kind: "paystar" });
  if (tetraminator) out.push({ id: "tetraminator", label: both ? `${RIAL_GATEWAY_LABEL} ۲` : RIAL_GATEWAY_LABEL, kind: "tetraminator" });
  const crypto = nowpaymentsCredentials(settings) !== null;
  if (crypto) out.push({ id: "nowpayments", label: CRYPTO_GATEWAY_LABEL, kind: "nowpayments" });
  const card = varizaCredentials(settings) !== null;
  if (card) out.push({ id: "variza", label: VARIZA_LABEL, kind: "variza" });
  if (settings.payments.demo) {
    for (const m of PAYMENT_METHODS) {
      if ((paystar || tetraminator || card) && m.id === "rial_gateway") continue;
      if (crypto && m.id === "usdt_trc20") continue;
      out.push({ id: m.id, label: m.label, kind: "demo" });
    }
  }
  return out;
}

export const tomanFor = (amountCents: number, tomanPerUsd: number) => Math.round((amountCents * tomanPerUsd) / 100);

export function tetraminatorCallbackUrl(origin: string, orderId: string) {
  return `${origin.replace(/\/$/, "")}/api/payments/tetraminator?order_id=${encodeURIComponent(orderId)}&sig=${signValue(`tetraminator:${orderId}`)}`;
}

export const tetraminatorCallbackValid = (orderId: string, sig: string) => checkSignedValue(`tetraminator:${orderId}`, sig);

export const rialFor = (amountCents: number, tomanPerUsd: number) => Math.round((amountCents * tomanPerUsd) / 100) * 10;

export type PurchaseResult =
  | { kind: "paid"; order: Order; account: TradingAccount }
  | { kind: "redirect"; order: Order; url: string };

export async function startPurchase(ex: Executor, input: PurchaseInput, opts: PurchaseOptions = {}): Promise<PurchaseResult> {
  if (!input.acceptTerms) {
    throw new DomainError("برای خرید چالش باید قوانین و شرایط را بپذیرید.");
  }
  const rules = await getRuleSet(ex);
  if (input.termsVersion && input.termsVersion !== rules.version) {
    throw new DomainError("قوانین همین حالا به‌روز شد. صفحه را دوباره باز کنید، قوانین تازه را بخوانید و دوباره بپذیرید.");
  }
  const settings = await getSiteSettings(ex);
  const method = paymentOptions(settings).find((m) => m.id === input.paymentMethod);
  if (!method) throw new DomainError("روش پرداخت را انتخاب کنید.");

  const [plan] = await ex.select().from(plans).where(eq(plans.id, input.planId)).limit(1);
  if (!plan || !plan.isActive) throw new DomainError("این چالش در حال حاضر قابل خرید نیست.");
  if (plan.kind === "target") await assertCanBuyTarget(ex, input.userId, plan);
  else if (plan.id !== TOURNAMENT_PLAN_ID) await assertCanBuyChallenge(ex, input.userId);

  const code = input.discountCode?.trim() ? await findUsableCode(ex, input.discountCode, new Date(), plan.id) : null;
  if (code && plan.kind === "target" && !codePlanIds(code)?.includes(plan.id)) throw new DomainError("این کد تخفیف برای چالش هدف نیست.");
  const discountCents = code ? discountFor(code, plan.priceCents) : 0;
  if (code) await reserveUse(ex, code.id);

  const [order] = await ex
    .insert(orders)
    .values({
      userId: input.userId,
      planId: plan.id,
      amountCents: plan.priceCents - discountCents,
      listPriceCents: plan.priceCents,
      discountCodeId: code?.id ?? null,
      discountCode: code?.code ?? null,
      discountCents,
      paymentMethod: method.id,
      termsVersion: rules.version,
      termsAcceptedAt: new Date(),
      termsIp: input.ip ?? null,
      rulesSnapshot: JSON.stringify(snapshotFromPlan(plan)),
    })
    .returning();

  return takePayment(ex, order, method, settings, { userId: input.userId, origin: input.origin, description: `خرید ${plan.name}` }, opts);
}

export async function takePayment(
  ex: Executor,
  order: Order,
  method: PaymentOption,
  settings: SiteSettings,
  input: { userId: string; origin?: string; description: string },
  opts: PurchaseOptions = {},
): Promise<PurchaseResult> {
  if (order.amountCents === 0) return { kind: "paid", ...(await completeOrder(ex, order.id, { reference: `FREE-${order.id.slice(0, 8).toUpperCase()}` }, opts.deliver)) };

  if (method.kind === "variza") return startVariza(ex, order, settings, input);

  if (method.kind === "paystar") {
    const keys = paystarCredentials(settings)!;
    const amountRial = rialFor(order.amountCents, keys.tomanPerUsd);
    const [buyer] = await ex.select({ name: users.name, email: users.email, phone: users.phone }).from(users).where(eq(users.id, input.userId));
    try {
      if (!input.origin) throw new DomainError("آدرس سایت برای بازگشت از درگاه مشخص نیست.");
      const started = await paystarCreate(
        { gatewayId: keys.gatewayId, signKey: keys.signKey, ...opts.paystar },
        {
          amountRial,
          orderId: order.id,
          callback: `${input.origin.replace(/\/$/, "")}/api/payments/paystar`,
          name: buyer?.name,
          phone: buyer?.phone ?? undefined,
          mail: buyer?.email,
          description: input.description,
        },
      );
      const [saved] = await ex.update(orders).set({ gatewayRef: started.refNum, gatewayAmountRial: amountRial }).where(eq(orders.id, order.id)).returning();
      return { kind: "redirect", order: saved, url: started.url };
    } catch (e) {
      await failOrder(ex, order.id);
      throw e;
    }
  }

  if (method.kind === "tetraminator") {
    const keys = tetraminatorCredentials(settings)!;
    const toman = tomanFor(order.amountCents, keys.tomanPerUsd);
    try {
      if (toman > keys.maxToman) {
        const ceiling = keys.maxToman % 1_000_000 === 0 ? `${faNum(keys.maxToman / 1_000_000)} میلیون` : faNum(keys.maxToman);
        throw new DomainError(`سقف خرید ریالی تا ${ceiling} تومان می‌باشد.`);
      }
      if (toman < keys.minToman) {
        throw new DomainError(
          `مبلغ ${faNum(toman)} تومان خارج از محدوده پرداخت تترامیناتور (${faNum(keys.minToman)} تا ${faNum(keys.maxToman)} تومان) است؛ روش پرداخت دیگری را انتخاب کنید.`,
        );
      }
      const base = keys.callbackBase || input.origin;
      if (!base) throw new DomainError("آدرس سایت برای وب‌هوک درگاه مشخص نیست.");
      if (isLocalAddress(base)) {
        throw new DomainError(
          `آدرس سایت (${base}) لوکال است و تترامیناتور آن را برای وب‌هوک نمی‌پذیرد. در پنل مدیریت ← پرداخت و تحویل حساب، «آدرس عمومی وب‌هوک» تترامیناتور را وارد کنید (یا SITE_URL را روی آدرس عمومی سایت بگذارید).`,
        );
      }
      const invoice = await tetraminatorCreate(
        { apiKey: keys.apiKey, baseUrl: keys.baseUrl, ...opts.tetraminator },
        { priceToman: toman, callbackUrl: tetraminatorCallbackUrl(base, order.id) },
      );
      const payUrl = keys.linkKind === "gateway" ? tetraminatorPayPage(keys.payPage, invoice.payId) : invoice.url;
      if (!payUrl) throw new DomainError("پاسخ درگاه تترامیناتور لینک پرداخت نداشت.");
      console.info(`[tetraminator] invoice ${invoice.payId}: payer sent to ${payUrl}`);
      const [saved] = await ex
        .update(orders)
        .set({ gatewayRef: invoice.payId, gatewayAmountRial: toman * 10, gatewayUrl: payUrl })
        .where(eq(orders.id, order.id))
        .returning();
      return { kind: "redirect", order: saved, url: payUrl };
    } catch (e) {
      await failOrder(ex, order.id);
      throw e;
    }
  }

  if (method.kind === "nowpayments") {
    const keys = nowpaymentsCredentials(settings)!;
    try {
      const base = keys.callbackBase || input.origin;
      if (!base) throw new DomainError("آدرس سایت برای وب‌هوک درگاه مشخص نیست.");
      if (isLocalAddress(base)) {
        throw new DomainError(
          `آدرس سایت (${base}) لوکال است و NOWPayments به آن اعلان پرداخت نمی‌فرستد. در پنل مدیریت ← پرداخت و تحویل حساب، «آدرس عمومی وب‌هوک» درگاه ارز دیجیتال را وارد کنید (یا SITE_URL را روی آدرس عمومی سایت بگذارید).`,
        );
      }
      const back = `${(input.origin || base).replace(/\/$/, "")}/dashboard/payments/${order.id}`;
      const invoice = await nowpaymentsCreateInvoice(
        { apiKey: keys.apiKey, sandbox: keys.sandbox, ...opts.nowpayments },
        { priceCents: order.amountCents, orderId: order.id, ipnUrl: `${base.replace(/\/$/, "")}/api/payments/nowpayments`, returnUrl: back, payCurrency: keys.payCurrency || undefined },
      );
      console.info(`[nowpayments] invoice ${invoice.id} for order ${order.id}`);
      const [saved] = await ex.update(orders).set({ gatewayRef: invoice.id, gatewayUrl: invoice.url }).where(eq(orders.id, order.id)).returning();
      return { kind: "redirect", order: saved, url: invoice.url };
    } catch (e) {
      await failOrder(ex, order.id);
      throw e;
    }
  }

  const charge = await demoProvider.charge({ orderId: order.id, amountCents: order.amountCents, method: method.id });
  if (!charge.ok) {
    await failOrder(ex, order.id);
    throw new DomainError(`پرداخت ناموفق بود: ${charge.reason}`);
  }
  return { kind: "paid", ...(await completeOrder(ex, order.id, { reference: charge.reference }, opts.deliver)) };
}

export type PurchaseOptions = { deliver?: "auto" | "manual"; paystar?: Partial<PayStarConfig>; tetraminator?: Partial<TetraminatorConfig>; nowpayments?: Partial<NowPaymentsConfig> };

export async function purchaseChallenge(ex: Executor, input: PurchaseInput, opts: PurchaseOptions = {}) {
  const result = await startPurchase(ex, input, opts);
  if (result.kind !== "paid") throw new DomainError("این روش پرداخت از درگاه انجام می‌شود.");
  return { order: result.order, account: result.account };
}

export async function failOrder(ex: Executor, orderId: string) {
  const [failed] = await ex
    .update(orders)
    .set({ status: "failed" })
    .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
    .returning();
  if (failed?.discountCodeId) await releaseUse(ex, failed.discountCodeId);
  return failed ?? null;
}

export async function completeOrder(
  ex: Executor,
  orderId: string,
  payment: { reference: string; card?: string | null; tracking?: string | null },
  deliver?: "auto" | "manual",
): Promise<{ order: Order; account: TradingAccount }> {
  return ex.transaction(async (tx) => {
    const [order] = await tx
      .update(orders)
      .set({ status: "paid", paidAt: new Date(), paymentRef: payment.reference, gatewayCard: payment.card ?? null, gatewayTracking: payment.tracking ?? null })
      .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
      .returning();
    if (!order) {
      const [done] = await tx.select().from(orders).where(eq(orders.id, orderId));
      const [account] = await tx
        .select()
        .from(tradingAccounts)
        .where(and(eq(tradingAccounts.orderId, orderId), inArray(tradingAccounts.phase, ["phase1", "tournament", "target1"])));
      if (done?.status !== "paid" || !account) throw new DomainError("این سفارش قابل پرداخت نیست.");
      return { order: done, account };
    }
    const [entry] = await tx.select().from(tournamentEntries).where(eq(tournamentEntries.orderId, order.id)).limit(1);
    if (entry) return { order, account: await openTournamentAccount(tx, entry) };
    if (order.planId === TOURNAMENT_PLAN_ID) throw new DomainError("ثبت‌نام تورنومنتِ این پرداخت پیدا نشد؛ با پشتیبانی تماس بگیرید.");
    const [plan] = await tx.select().from(plans).where(eq(plans.id, order.planId));
    const target = plan.kind === "target";
    const [created] = await tx
      .insert(tradingAccounts)
      .values({
        userId: order.userId,
        orderId: order.id,
        planId: plan.id,
        phase: target ? "target1" : "phase1",
        status: "awaiting_credentials",
        platform: plan.platform,
        startingBalance: plan.accountSize,
      })
      .returning();
    await logActivity(tx, {
      actorId: order.userId,
      action: "order.paid",
      entityType: "order",
      entityId: order.id,
      summary: `خرید ${target ? `چالش هدف ${plan.name}` : `چالش ${sizeLabel(plan.accountSize)}`} پرداخت شد${order.discountCode ? ` با کد تخفیف ${order.discountCode}` : ""}`,
    });
    const auto = deliver ? deliver === "auto" : target || (await getSiteSettings(tx)).delivery.autoPhase1;
    const account = auto ? await deliverAutomatically(tx, created.id) : created;
    if (!target) await afterPurchase(tx, order.userId);
    return { order, account };
  });
}

export type PaystarReturn = { status?: string; order_id?: string; ref_num?: string; card_number?: string; tracking_code?: string };

export async function finishPaystarPayment(
  ex: Executor,
  q: PaystarReturn,
  opts: { paystar?: Partial<PayStarConfig> } = {},
): Promise<{ ok: true; orderId: string; tournamentId?: string } | { ok: false; orderId: string | null; message: string; tournamentId?: string }> {
  const result = await finishPaystar(ex, q, opts);
  if (!result.orderId) return result;
  const [entry] = await ex.select({ tournamentId: tournamentEntries.tournamentId }).from(tournamentEntries).where(eq(tournamentEntries.orderId, result.orderId)).limit(1);
  return entry ? { ...result, tournamentId: entry.tournamentId } : result;
}

async function finishPaystar(
  ex: Executor,
  q: PaystarReturn,
  opts: { paystar?: Partial<PayStarConfig> },
): Promise<{ ok: true; orderId: string } | { ok: false; orderId: string | null; message: string }> {
  const [order] = q.order_id ? await ex.select().from(orders).where(eq(orders.id, q.order_id)).limit(1) : [];
  if (!order || order.paymentMethod !== "paystar") return { ok: false, orderId: null, message: "سفارش این پرداخت پیدا نشد." };
  if (order.status === "paid") return { ok: true, orderId: order.id };
  if (order.status !== "pending") return { ok: false, orderId: order.id, message: "این سفارش قبلاً ناموفق ثبت شده است؛ دوباره خرید کنید." };
  if (!order.gatewayRef || q.ref_num !== order.gatewayRef || !order.gatewayAmountRial) {
    return { ok: false, orderId: order.id, message: "اطلاعات بازگشت از درگاه با این سفارش نمی‌خواند." };
  }
  if (String(q.status) !== "1") {
    await failOrder(ex, order.id);
    return { ok: false, orderId: order.id, message: "پرداخت انجام نشد یا لغو شد؛ مبلغی کسر نشده است (اگر کسر شده باشد، بانک آن را برمی‌گرداند)." };
  }
  const keys = paystarCredentials(await getSiteSettings(ex), { evenIfOff: true });
  if (!keys) return { ok: false, orderId: order.id, message: "تنظیمات درگاه پی‌استار کامل نیست؛ با پشتیبانی تماس بگیرید." };
  const verified = await paystarVerify(
    { gatewayId: keys.gatewayId, signKey: keys.signKey, ...opts.paystar },
    { amountRial: order.gatewayAmountRial, refNum: order.gatewayRef, cardNumber: q.card_number, trackingCode: q.tracking_code },
  );
  if (!verified.ok) {
    await failOrder(ex, order.id);
    return { ok: false, orderId: order.id, message: `پرداخت تأیید نشد (${verified.message}). اگر مبلغ کسر شده، طبق قوانین بانکی برگشت داده می‌شود.` };
  }
  if (verified.priceRial !== null && verified.priceRial !== order.gatewayAmountRial) {
    await logActivity(ex, { actorId: null, action: "order.amount_mismatch", entityType: "order", entityId: order.id, summary: `مبلغ تأییدشده پی‌استار (${verified.priceRial} ریال) با سفارش (${order.gatewayAmountRial} ریال) نمی‌خواند` });
    return { ok: false, orderId: order.id, message: "مبلغ پرداخت‌شده با سفارش نمی‌خواند؛ با پشتیبانی تماس بگیرید." };
  }
  await completeOrder(ex, order.id, { reference: q.tracking_code || order.gatewayRef, card: verified.cardNumber ?? q.card_number ?? null, tracking: q.tracking_code ?? null });
  return { ok: true, orderId: order.id };
}

export function parseRules(order: { rulesSnapshot: string }): RulesSnapshot {
  return JSON.parse(order.rulesSnapshot) as RulesSnapshot;
}

export async function listOrders(ex: Executor, filter: { userId?: string } = {}) {
  const rows = await ex
    .select({
      order: orders,
      cardReason: varizaLinks.reason,
      planName: sql<string>`coalesce('ورودی ' || ${tournaments.name}, ${plans.name})`,
      accountSize: sql<number>`coalesce(${tournaments.startingBalance}, ${plans.accountSize})`,
      tournamentId: tournaments.id,
      userName: users.name,
      userEmail: users.email,
    })
    .from(orders)
    .innerJoin(plans, eq(plans.id, orders.planId))
    .innerJoin(users, eq(users.id, orders.userId))
    .leftJoin(varizaLinks, eq(varizaLinks.orderId, orders.id))
    .leftJoin(tournamentEntries, eq(tournamentEntries.orderId, orders.id))
    .leftJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .where(and(ne(orders.status, "demo"), filter.userId ? eq(orders.userId, filter.userId) : undefined))
    .orderBy(desc(orders.createdAt));
  return rows.map(({ order, ...rest }) => ({ ...order, ...rest }));
}


export type PaymentCheck =
  | { paid: true; orderId: string }
  | { paid: false; orderId: string | null; state: "pending" | "expired" | "failed" | "error"; message: string; chosen?: boolean; retry?: boolean };
export type TetraminatorCheck = PaymentCheck;

export async function finishTetraminatorPayment(
  ex: Executor,
  orderId: string,
  opts: { tetraminator?: Partial<TetraminatorConfig>; now?: Date } = {},
): Promise<TetraminatorCheck> {
  const [order] = await ex.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order || order.paymentMethod !== "tetraminator") return { paid: false, orderId: null, state: "error", message: "سفارش این پرداخت پیدا نشد." };
  if (order.status === "paid") return { paid: true, orderId: order.id };
  if (order.status === "failed" && order.gatewayRef && order.gatewayAmountRial) return paidAfterCancel(ex, order, opts);
  if (order.status !== "pending") return { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
  if (!order.gatewayRef || !order.gatewayAmountRial) return { paid: false, orderId: order.id, state: "error", message: "فاکتور تترامیناتور این سفارش ساخته نشده است." };
  const keys = tetraminatorCredentials(await getSiteSettings(ex), { evenIfOff: true });
  if (!keys) return { paid: false, orderId: order.id, state: "error", message: "تنظیمات درگاه تترامیناتور کامل نیست؛ با پشتیبانی تماس بگیرید." };

  const answer = await tetraminatorInquiry({ apiKey: keys.apiKey, baseUrl: keys.baseUrl, ...opts.tetraminator }, order.gatewayRef);
  if (!answer.found) return { paid: false, orderId: order.id, state: "error", message: `استعلام پرداخت انجام نشد: ${answer.message}.` };
  if (!answer.paid && tetraminatorClosed(answer.paymentStatus)) {
    console.info(`[tetraminator] invoice ${order.gatewayRef}: ${answer.paymentStatus}; order ${order.id} cancelled`);
    await cancelOrder(ex, order, null, `فاکتور در درگاه تترامیناتور بسته شد (${answer.paymentStatus})`);
    return { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
  }
  if (!answer.paid) {
    const expired = +(opts.now ?? new Date()) - +order.createdAt > TETRAMINATOR_PAY_MINUTES * 60_000;
    return expired
      ? { paid: false, orderId: order.id, state: "expired", message: "مهلت ۶۰ دقیقه‌ای پرداخت این فاکتور تمام شده و پرداختی ثبت نشده است؛ دوباره خرید کنید." }
      : { paid: false, orderId: order.id, state: "pending", message: "پرداخت هنوز تأیید نشده است." };
  }
  const asked = order.gatewayAmountRial / 10;
  if (answer.amountToman !== asked) {
    await logActivity(ex, {
      actorId: null,
      action: "order.amount_mismatch",
      entityType: "order",
      entityId: order.id,
      summary: `مبلغ استعلام تترامیناتور (${answer.amountToman ?? "نامعلوم"} تومان) با سفارش (${asked} تومان) نمی‌خواند`,
    });
    return { paid: false, orderId: order.id, state: "error", message: "مبلغ پرداخت‌شده با سفارش نمی‌خواند؛ با پشتیبانی تماس بگیرید." };
  }
  await completeOrder(ex, order.id, { reference: order.gatewayRef, tracking: order.gatewayRef });
  return { paid: true, orderId: order.id };
}

const CANCELLED_MESSAGE = "این پرداخت لغو شده است و لینک آن دیگر پرداخت نمی‌شود؛ در صورت نیاز دوباره خرید کنید.";

export const tetraminatorClosed = (status: string) => /cancel|expire|fail|reject|void/i.test(status);

async function cancelOrder(ex: Executor, order: Order, actorId: string | null, why: string) {
  const failed = await failOrder(ex, order.id);
  if (!failed) return;
  await logActivity(ex, { actorId, action: "order.cancelled", entityType: "order", entityId: order.id, summary: `پرداخت سفارش ${order.id.slice(0, 8).toUpperCase()} لغو شد: ${why}` });
}

export async function cancelTetraminatorPayment(
  ex: Executor,
  input: { orderId: string; userId: string },
  opts: { tetraminator?: Partial<TetraminatorConfig> } = {},
): Promise<TetraminatorCheck> {
  const [order] = await ex.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
  if (!order || order.userId !== input.userId || order.paymentMethod !== "tetraminator") throw new DomainError("سفارش پیدا نشد.");
  if (order.status === "paid") return { paid: true, orderId: order.id };
  if (order.status !== "pending") return { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
  const check = await finishTetraminatorPayment(ex, order.id, opts).catch(() => null);
  if (check?.paid) return check;
  await cancelOrder(ex, order, input.userId, "انصراف معامله‌گر");
  return { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
}

async function paidAfterCancel(ex: Executor, order: Order, opts: { tetraminator?: Partial<TetraminatorConfig> }): Promise<TetraminatorCheck> {
  const cancelled: TetraminatorCheck = { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
  const keys = tetraminatorCredentials(await getSiteSettings(ex), { evenIfOff: true });
  if (!keys) return cancelled;
  const answer = await tetraminatorInquiry({ apiKey: keys.apiKey, baseUrl: keys.baseUrl, ...opts.tetraminator }, order.gatewayRef!);
  if (!answer.found || !answer.paid || answer.amountToman !== order.gatewayAmountRial! / 10) return cancelled;
  const label = order.id.slice(0, 8).toUpperCase();
  await ex.update(orders).set({ status: "pending" }).where(and(eq(orders.id, order.id), eq(orders.status, "failed")));
  try {
    await completeOrder(ex, order.id, { reference: order.gatewayRef!, tracking: order.gatewayRef });
  } catch (e) {
    if (!isDomainError(e)) throw e;
    await ex.update(orders).set({ status: "failed" }).where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
    await logActivity(ex, {
      actorId: null,
      action: "order.paid_after_cancel",
      entityType: "order",
      entityId: order.id,
      summary: `فاکتور تترامیناتور سفارش لغوشده ${label} (${order.gatewayRef}) بعد از لغو پرداخت شد و سفارش قابل انجام نیست؛ مبلغ را بازپرداخت یا بررسی کنید.`,
    });
    return { paid: false, orderId: order.id, state: "error", message: "این فاکتور پس از لغو پرداخت شده است؛ پشتیبانی آن را بررسی می‌کند." };
  }
  await logActivity(ex, {
    actorId: null,
    action: "order.paid_after_cancel",
    entityType: "order",
    entityId: order.id,
    summary: `فاکتور تترامیناتور سفارش لغوشده ${label} بعد از لغو پرداخت شد؛ سفارش انجام شد.`,
  });
  return { paid: true, orderId: order.id };
}

export async function paidOrderPath(ex: Executor, orderId: string) {
  const [entry] = await ex.select({ tournamentId: tournamentEntries.tournamentId }).from(tournamentEntries).where(eq(tournamentEntries.orderId, orderId)).limit(1);
  if (entry) return `/dashboard/tournaments/${entry.tournamentId}?joined=1`;
  const [bought] = await ex.select({ kind: plans.kind }).from(orders).innerJoin(plans, eq(plans.id, orders.planId)).where(eq(orders.id, orderId)).limit(1);
  return bought?.kind === "target" ? `/dashboard/target?purchased=${encodeURIComponent(orderId)}` : `/dashboard?purchased=${encodeURIComponent(orderId)}`;
}


const NOW_POLL_MS = 30_000;
const NOW_IN_FLIGHT = new Set(["confirming", "confirmed", "sending"]);

type NowTracking = { paymentId: string | null; status: string | null; at: number | null };
function nowTracking(value: string | null): NowTracking {
  const m = /^(\d{1,20})(?:\|([a-z_]{1,30})\|(\d{10,14}))?$/.exec(value ?? "");
  return m ? { paymentId: m[1], status: m[2] ?? null, at: m[3] ? Number(m[3]) : null } : { paymentId: null, status: null, at: null };
}
const nowTrackingValue = (paymentId: string, status: string, at: Date) => `${paymentId}|${status}|${+at}`;

const NOW_TEXT: Record<string, string> = {
  none: "منتظر انتخاب ارز و واریز",
  waiting: "ارز انتخاب شد؛ منتظر واریز شما",
  confirming: "واریز دیده شد؛ در انتظار تأیید شبکه",
  confirmed: "واریز تأیید شد؛ در حال نهایی شدن",
  sending: "واریز تأیید شد؛ در حال نهایی شدن",
};

function nowFromStatus(orderId: string, status: string | null): PaymentCheck {
  if (status === "partially_paid") {
    return { paid: false, orderId, state: "error", chosen: true, message: "کمتر از مبلغ فاکتور واریز شده است؛ تحویل خودکار انجام نمی‌شود و پشتیبانی بررسی می‌کند. شماره سفارش را برای پشتیبانی بفرستید." };
  }
  return { paid: false, orderId, state: "pending", chosen: status !== null, message: NOW_TEXT[status ?? "none"] ?? "پرداخت هنوز تأیید نشده است." };
}

async function logOnce(ex: Executor, entry: { actorId: string | null; action: string; entityType: string; entityId: string; summary: string }) {
  const [dup] = await ex
    .select({ id: activity.id })
    .from(activity)
    .where(and(eq(activity.entityId, entry.entityId), eq(activity.action, entry.action), eq(activity.summary, entry.summary)))
    .limit(1);
  if (!dup) await logActivity(ex, entry);
}

export async function finishNowPaymentsPayment(
  ex: Executor,
  orderId: string,
  opts: { nowpayments?: Partial<NowPaymentsConfig>; now?: Date; paymentId?: string | null; fresh?: boolean } = {},
): Promise<PaymentCheck> {
  const now = opts.now ?? new Date();
  const [order] = await ex.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order || order.paymentMethod !== "nowpayments") return { paid: false, orderId: null, state: "error", message: "سفارش این پرداخت پیدا نشد." };
  const ipnId = validNowId(opts.paymentId);
  if (order.status === "paid") {
    if (ipnId && ipnId !== order.paymentRef) await noteExtraNowPayment(ex, order, ipnId, opts);
    return { paid: true, orderId: order.id };
  }
  const cancelled = order.status !== "pending";
  const cancelledResult: PaymentCheck = { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
  if (cancelled && order.status !== "failed") return cancelledResult;
  if (!order.gatewayRef) return { paid: false, orderId: order.id, state: "error", message: "فاکتور NOWPayments این سفارش ساخته نشده است." };

  const tracked = nowTracking(order.gatewayTracking);
  const candidate = ipnId ?? tracked.paymentId;
  if (!candidate) return cancelled ? cancelledResult : nowFromStatus(order.id, null);
  if (!ipnId && !opts.fresh && !cancelled && tracked.status && tracked.at && +now - tracked.at < NOW_POLL_MS) return nowFromStatus(order.id, tracked.status);

  const keys = nowpaymentsCredentials(await getSiteSettings(ex), { evenIfOff: true });
  if (!keys) return { paid: false, orderId: order.id, state: "error", message: "تنظیمات درگاه ارز دیجیتال کامل نیست؛ با پشتیبانی تماس بگیرید." };
  const answer = await nowpaymentsPayment(nowConfig(keys, opts), candidate);
  if (!answer.found) return { paid: false, orderId: order.id, state: "error", retry: true, message: `استعلام پرداخت انجام نشد: ${answer.message}.` };
  const p = answer.payment;

  if (p.orderId !== order.id || (p.invoiceId !== null && p.invoiceId !== order.gatewayRef)) {
    await logOnce(ex, {
      actorId: null,
      action: "order.payment_mismatch",
      entityType: "order",
      entityId: order.id,
      summary: `اعلان NOWPayments به پرداخت ${p.paymentId} اشاره کرد که مال سفارش ${order.id.slice(0, 8).toUpperCase()} نیست (سفارش آن: ${p.orderId ?? "نامعلوم"})؛ رد شد.`,
    });
    return { paid: false, orderId: order.id, state: "error", message: "پرداخت اعلام‌شده مال این سفارش نیست." };
  }
  if (p.invoiceId === null) console.warn(`[nowpayments] payment ${p.paymentId} has no invoice_id; matched on order_id and amount only`);

  if (p.status === "finished") return settleNowFinished(ex, order, p, cancelled);
  if (cancelled) return cancelledResult;

  if (p.status === "expired" || p.status === "failed" || p.status === "refunded") {
    if (tracked.paymentId && tracked.paymentId !== p.paymentId) return nowFromStatus(order.id, tracked.status);
    console.info(`[nowpayments] payment ${p.paymentId}: ${p.status}; order ${order.id} cancelled`);
    await cancelOrder(ex, order, null, `پرداخت در NOWPayments پایان یافت (${p.status})`);
    return p.status === "expired"
      ? { paid: false, orderId: order.id, state: "expired", message: "مهلت پرداخت این سفارش تمام شده و واریزی کامل ثبت نشده است؛ دوباره خرید کنید." }
      : { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
  }

  await ex
    .update(orders)
    .set({ gatewayTracking: nowTrackingValue(p.paymentId, p.status, now) })
    .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
  if (p.status === "partially_paid") {
    await logOnce(ex, {
      actorId: null,
      action: "order.partially_paid",
      entityType: "order",
      entityId: order.id,
      summary: `پرداخت ${p.paymentId} سفارش ${order.id.slice(0, 8).toUpperCase()} ناقص است: ${p.actuallyPaid ?? "؟"} ${p.payCurrency ?? ""} رسیده و کمتر از مبلغ فاکتور (${order.amountCents / 100} دلار) است؛ تحویل داده نشد. با خریدار هماهنگ کنید یا مبلغ را برگردانید.`,
    });
  }
  return nowFromStatus(order.id, p.status);
}

const nowConfig = (keys: NowPaymentsCredentials, opts: { nowpayments?: Partial<NowPaymentsConfig> }): NowPaymentsConfig => ({ apiKey: keys.apiKey, sandbox: keys.sandbox, ...opts.nowpayments });

async function settleNowFinished(ex: Executor, order: Order, p: NowPayment, cancelled: boolean): Promise<PaymentCheck> {
  const label = order.id.slice(0, 8).toUpperCase();
  const cents = p.priceAmount === null ? null : Math.round(p.priceAmount * 100);
  if (cents !== order.amountCents || p.priceCurrency !== "usd") {
    await logOnce(ex, {
      actorId: null,
      action: "order.amount_mismatch",
      entityType: "order",
      entityId: order.id,
      summary: `مبلغ فاکتور پرداخت ${p.paymentId} در NOWPayments (${p.priceAmount ?? "نامعلوم"} ${p.priceCurrency ?? ""}) با سفارش ${label} (${order.amountCents / 100} دلار) نمی‌خواند؛ تحویل داده نشد.`,
    });
    return { paid: false, orderId: order.id, state: "error", message: "مبلغ پرداخت‌شده با سفارش نمی‌خواند؛ با پشتیبانی تماس بگیرید." };
  }
  if (p.parentPaymentId) {
    await logOnce(ex, {
      actorId: null,
      action: "order.extra_payment",
      entityType: "order",
      entityId: order.id,
      summary: `واریز تکراری (پرداخت ${p.paymentId}) به آدرس پرداخت ${p.parentPaymentId} برای سفارش ${label} رسید؛ خودکار تحویل داده نمی‌شود. بازپرداخت یا بررسی کنید.`,
    });
    return { paid: false, orderId: order.id, state: "error", message: "واریز تکراری به آدرس پرداخت قبلی ثبت شد؛ پشتیبانی آن را بررسی می‌کند." };
  }
  const payment = { reference: p.paymentId, tracking: p.payinHash ?? p.paymentId };
  if (!cancelled) {
    await completeOrder(ex, order.id, payment);
    return { paid: true, orderId: order.id };
  }
  await ex.update(orders).set({ status: "pending" }).where(and(eq(orders.id, order.id), eq(orders.status, "failed")));
  try {
    await completeOrder(ex, order.id, payment);
  } catch (e) {
    if (!isDomainError(e)) throw e;
    await ex.update(orders).set({ status: "failed" }).where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
    await logOnce(ex, {
      actorId: null,
      action: "order.paid_after_cancel",
      entityType: "order",
      entityId: order.id,
      summary: `پرداخت ${p.paymentId} سفارش لغوشده ${label} بعد از لغو کامل شد و سفارش قابل انجام نیست؛ مبلغ را بازپرداخت یا بررسی کنید.`,
    });
    return { paid: false, orderId: order.id, state: "error", message: "این پرداخت پس از لغو انجام شده است؛ پشتیبانی آن را بررسی می‌کند." };
  }
  await logOnce(ex, {
    actorId: null,
    action: "order.paid_after_cancel",
    entityType: "order",
    entityId: order.id,
    summary: `پرداخت ${p.paymentId} سفارش لغوشده ${label} بعد از لغو کامل شد؛ سفارش انجام شد.`,
  });
  return { paid: true, orderId: order.id };
}

async function noteExtraNowPayment(ex: Executor, order: Order, paymentId: string, opts: { nowpayments?: Partial<NowPaymentsConfig> }) {
  const keys = nowpaymentsCredentials(await getSiteSettings(ex), { evenIfOff: true });
  if (!keys) return;
  const answer = await nowpaymentsPayment(nowConfig(keys, opts), paymentId);
  if (!answer.found || answer.payment.orderId !== order.id || answer.payment.status !== "finished") return;
  await logOnce(ex, {
    actorId: null,
    action: "order.extra_payment",
    entityType: "order",
    entityId: order.id,
    summary: `واریز دوم (پرداخت ${paymentId}) برای سفارش ${order.id.slice(0, 8).toUpperCase()} رسید که قبلاً پرداخت شده بود؛ برای بازپرداخت یا بررسی.`,
  });
}

export async function cancelNowPaymentsPayment(
  ex: Executor,
  input: { orderId: string; userId: string },
  opts: { nowpayments?: Partial<NowPaymentsConfig>; now?: Date } = {},
): Promise<PaymentCheck> {
  const [order] = await ex.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
  if (!order || order.userId !== input.userId || order.paymentMethod !== "nowpayments") throw new DomainError("سفارش پیدا نشد.");
  if (order.status === "paid") return { paid: true, orderId: order.id };
  if (order.status !== "pending") return { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
  const check = await finishNowPaymentsPayment(ex, order.id, { ...opts, fresh: true }).catch(() => null);
  if (check?.paid) return check;
  if (check && !check.paid && check.state !== "pending" && check.state !== "error") return check;
  const [now] = await ex.select().from(orders).where(eq(orders.id, order.id)).limit(1);
  if (now.status !== "pending") return { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
  const status = nowTracking(now.gatewayTracking).status;
  if (status && NOW_IN_FLIGHT.has(status)) {
    return { paid: false, orderId: order.id, state: "error", chosen: true, message: "واریز شما در شبکه دیده شده و در حال تأیید است؛ تا پایان تأیید نمی‌شود آن را لغو کرد. چند دقیقه صبر کنید." };
  }
  await cancelOrder(ex, order, input.userId, "انصراف معامله‌گر");
  return { paid: false, orderId: order.id, state: "failed", message: CANCELLED_MESSAGE };
}


export async function finishPayment(ex: Executor, orderId: string, opts: { fresh?: boolean } = {}): Promise<PaymentCheck> {
  const [row] = await ex.select({ method: orders.paymentMethod }).from(orders).where(eq(orders.id, orderId)).limit(1);
  return row?.method === "nowpayments" ? finishNowPaymentsPayment(ex, orderId, opts) : finishTetraminatorPayment(ex, orderId);
}

async function cancelCard(ex: Executor, orderId: string, userId: string): Promise<PaymentCheck> {
  return ex.transaction(async (tx): Promise<PaymentCheck> => {
    const [order] = await tx.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.userId, userId), eq(orders.paymentMethod, "variza")));
    if (!order) throw new DomainError("سفارش پیدا نشد.");
    if (order.status === "paid") return { paid: true, orderId };
    const closed = { paid: false, orderId, state: "failed", message: "سفارش بسته شده است. از لینک قبلی پرداخت نکنید." } as const;
    if (order.status !== "pending") return closed;
    const blocked = { paid: false, orderId, state: "error", message: "وضعیت پرداخت نیاز به بررسی دارد. دوباره واریز نکنید و با پشتیبانی تماس بگیرید." } as const;
    const [link] = await tx.select().from(varizaLinks).where(eq(varizaLinks.orderId, orderId));
    if (link?.status !== "open" || !link.slug || link.slug !== order.gatewayRef || !order.gatewayUrl || link.paidAt) return blocked;
    const d = varizaDeliveries;
    const [waiting] = await tx.select({ id: d.id }).from(d).where(and(eq(d.slug, link.slug),
      sql`(${d.status} in ('pending','processing','failed') or ${d.event} = 'payment.paid' or ${d.reason} = 'amount mismatch')`)).limit(1);
    if (waiting || !(await failOrder(tx, orderId))) return blocked;
    await tx.update(varizaLinks).set({ reason: "user_cancelled" }).where(eq(varizaLinks.orderId, orderId));
    await logActivity(tx, { actorId: userId, action: "order.cancelled", entityType: "order", entityId: orderId, summary: "انصراف کاربر از پرداخت کارت به کارت" });
    return closed;
  });
}

export async function cancelPayment(ex: Executor, input: { orderId: string; userId: string }): Promise<PaymentCheck> {
  const [row] = await ex.select({ method: orders.paymentMethod }).from(orders).where(eq(orders.id, input.orderId)).limit(1);
  if (row?.method === "variza") return cancelCard(ex, input.orderId, input.userId);
  return row?.method === "nowpayments" ? cancelNowPaymentsPayment(ex, input) : cancelTetraminatorPayment(ex, input);
}
