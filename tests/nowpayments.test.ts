import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, discountCodes, orders, plans, siteSettings, tournamentEntries, tradingAccounts, users } from "@/server/db/schema";
import {
  cancelNowPaymentsPayment,
  cancelPayment,
  finishNowPaymentsPayment,
  finishPayment,
  paidOrderPath,
  paymentOptions,
  startPurchase,
} from "@/server/services/orders";
import { getSiteSettings, nowpaymentsCredentials, saveSiteSettings } from "@/server/services/site-settings";
import { challengeLimitReason } from "@/server/services/account-limits";
import { createDiscountCode } from "@/server/services/discounts";
import { joinTournament, openTournament, saveTournament } from "@/server/services/tournaments";
import { NOWPAYMENTS_API, NOWPAYMENTS_SANDBOX_API, describeRejectedNotification, nowpaymentsSign, nowpaymentsTest, verifyNowpaymentsSignature } from "@/server/nowpayments";
import { POST as ipnPost } from "@/app/api/payments/nowpayments/route";
import { DEFAULT_RULES, NUMBER_CRITERIA } from "@/lib/tournament";

const KEY = "now-key-abc";
const IPN = "ipn-secret-xyz";
const ORIGIN = "https://greencapital.example";
const A_DAY = 86_400_000;

type Pay = Record<string, unknown> & { payment_id: number; payment_status: string; order_id: string; invoice_id: string };

function fakeNow(base = NOWPAYMENTS_API) {
  const invoices = new Map<string, { orderId: string; body: Record<string, unknown> }>();
  const payments = new Map<string, Pay>();
  const calls: { method: string; path: string; key: string | null; body: Record<string, unknown> | null }[] = [];
  let inv = 5_000_000_000;
  let pay = 6_000_000_000;
  const fetchImpl = async (url: string, init: RequestInit) => {
    const path = url.replace(`${base}/`, "");
    const key = new Headers(init.headers).get("x-api-key");
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ method: String(init.method), path, key, body });
    if (path === "status") return Response.json({ message: "OK" });
    if (key !== KEY) return Response.json({ status: false, statusCode: 403, code: "INVALID_API_KEY", message: "Invalid api key" }, { status: 403 });
    if (path === "merchant/coins") return Response.json({ selectedCurrencies: ["btc", "usdttrc20", "eth"] });
    if (path === "invoice") {
      const id = String(++inv);
      invoices.set(id, { orderId: String(body?.order_id), body: body! });
      return Response.json(
        { id, order_id: body?.order_id, price_amount: String(body?.price_amount), price_currency: body?.price_currency, invoice_url: `https://nowpayments.io/payment/?iid=${id}`, ipn_callback_url: body?.ipn_callback_url },
        { status: 200 },
      );
    }
    const m = /^payment\/(\d+)$/.exec(path);
    if (m) {
      const p = payments.get(m[1]);
      return p ? Response.json(p) : Response.json({ message: "not found" }, { status: 404 });
    }
    return Response.json({}, { status: 404 });
  };
  return {
    fetchImpl,
    invoices,
    payments,
    calls,
    inquiries: () => calls.filter((c) => c.path.startsWith("payment/")).length,
    choose(invoiceId: string, over: Partial<Pay> = {}): Pay {
      const id = ++pay;
      const i = invoices.get(invoiceId)!;
      const p: Pay = {
        payment_id: id,
        payment_status: "waiting",
        pay_address: "TTestAddress",
        price_amount: Number(i.body.price_amount),
        price_currency: "usd",
        pay_amount: 49.2,
        actually_paid: 0,
        pay_currency: "usdttrc20",
        order_id: i.orderId,
        invoice_id: invoiceId,
        order_description: String(i.body.order_description),
        ...over,
      };
      payments.set(String(id), p);
      return p;
    },
    set(p: Pay, patch: Record<string, unknown>) {
      Object.assign(p, patch);
    },
  };
}
type Fake = ReturnType<typeof fakeNow>;

let seq = 0;
async function people() {
  seq++;
  const [admin] = await db.insert(users).values({ name: `a${seq}`, email: `a${seq}@now.test`, passwordHash: "x", role: "admin" }).returning();
  const [trader] = await db.insert(users).values({ name: `t${seq}`, email: `t${seq}@now.test`, passwordHash: "x" }).returning();
  return { admin, trader };
}

async function cheapPlan(kind?: "target") {
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش ۵ هزار دلاری", accountSize: 5_000, priceCents: 4_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80, ...(kind ? { kind } : {}) })
    .returning();
  return plan;
}

const settings = (adminId: string, over: Partial<Parameters<typeof saveSiteSettings>[2]> = {}) =>
  saveSiteSettings(db, adminId, {
    autoPhase1: true,
    demo: false,
    paystarEnabled: false,
    gatewayId: "",
    signKey: "",
    tomanPerUsd: 0,
    nowEnabled: true,
    nowApiKey: KEY,
    nowIpnSecret: IPN,
    ...over,
  });

const statusOf = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0].status;
const orderOf = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];
const notes = async (id: string) => (await db.select().from(activity).where(eq(activity.entityId, id))).map((a) => a.action);

describe("NOWPayments settings", async () => {
  const { admin } = await people();

  it("needs an API key and an IPN secret to switch on, keeps both encrypted, and shows one crypto option", async () => {
    await db.delete(siteSettings).where(eq(siteSettings.key, "payments"));
    await expect(settings(admin.id, { nowApiKey: "" })).rejects.toThrow(/کلید API/);
    await expect(settings(admin.id, { nowIpnSecret: "" })).rejects.toThrow(/کلید IPN/);
    await expect(settings(admin.id, { nowPayCurrency: "usdt trc20!" })).rejects.toThrow(/ارز پرداخت/);
    await expect(settings(admin.id, { nowCallbackBase: "http://192.168.1.5:3000" })).rejects.toThrow(/عمومی/);
    await settings(admin.id, { nowPayCurrency: "USDTTRC20", nowSandbox: true });

    const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, "payments"));
    expect(row.value).not.toContain(KEY);
    expect(row.value).not.toContain(IPN);
    const s = await getSiteSettings(db);
    expect(nowpaymentsCredentials(s)).toMatchObject({ apiKey: KEY, ipnSecret: IPN, sandbox: true, payCurrency: "usdttrc20", callbackBase: "" });
    expect(s.payments.tomanPerUsd).toBe(0);
    expect(paymentOptions(s).map((o) => [o.id, o.label, o.kind])).toEqual([["nowpayments", "پرداخت با ارز دیجیتال", "nowpayments"]]);
    await settings(admin.id, { nowApiKey: "", nowIpnSecret: "", nowSandbox: false });
    expect(nowpaymentsCredentials(await getSiteSettings(db))).toMatchObject({ apiKey: KEY, ipnSecret: IPN, sandbox: false });
    const logged = (await db.select().from(activity).where(eq(activity.action, "settings.updated"))).map((a) => a.summary).join("\n");
    expect(logged).toContain("ارز دیجیتال");
    expect(logged).not.toContain(KEY);
    expect(logged).not.toContain(IPN);
  });

  it("is one of the methods that count, and the test Tether option steps aside while it is on", async () => {
    await expect(settings(admin.id, { nowEnabled: false })).rejects.toThrow(/دست‌کم یک روش/);
    await settings(admin.id, { demo: true });
    const methods = paymentOptions(await getSiteSettings(db)).map((o) => o.id);
    expect(methods).toContain("nowpayments");
    expect(methods).toContain("rial_gateway");
    expect(methods).not.toContain("usdt_trc20");
    await settings(admin.id, { demo: true, nowEnabled: false });
    expect(paymentOptions(await getSiteSettings(db)).map((o) => o.id)).toEqual(["usdt_trc20", "rial_gateway"]);
    await settings(admin.id);
  });

  it("tests the connection on the real or the sandbox server without creating anything", async () => {
    const real = fakeNow();
    expect(await nowpaymentsTest({ apiKey: KEY, fetchImpl: real.fetchImpl })).toMatchObject({ ok: true, currencies: ["btc", "usdttrc20", "eth"] });
    expect(real.calls.map((c) => c.path)).toEqual(["status", "merchant/coins"]);
    expect(real.calls[0].key).toBeNull();
    const sandbox = fakeNow(NOWPAYMENTS_SANDBOX_API);
    expect(await nowpaymentsTest({ apiKey: KEY, sandbox: true, fetchImpl: sandbox.fetchImpl })).toMatchObject({ ok: true });
    expect(await nowpaymentsTest({ apiKey: "sandbox-key", fetchImpl: real.fetchImpl })).toMatchObject({ ok: false, message: expect.stringContaining("کلید API نامعتبر") });
    expect(real.invoices.size).toBe(0);
  });
});

describe("the signature of a notification", () => {
  const body = { payment_id: 123, payment_status: "finished", order_id: "o1", price_amount: 49, fee: { currency: "trx", depositFee: 0.1 }, tags: ["b", "a"] };
  const raw = JSON.stringify(body);

  it("accepts the signature of the body with its keys sorted, either way NOWPayments' samples sort an array", () => {
    const sig = nowpaymentsSign(body, IPN);
    expect(verifyNowpaymentsSignature(raw, sig, IPN)).toMatchObject({ ok: true });
    const nodeStyle = { ...body, tags: { "0": "b", "1": "a" } };
    expect(verifyNowpaymentsSignature(raw, nowpaymentsSign(nodeStyle, IPN), IPN)).toMatchObject({ ok: true });
    const shuffled = JSON.stringify({ tags: body.tags, fee: { depositFee: 0.1, currency: "trx" }, price_amount: 49, order_id: "o1", payment_status: "finished", payment_id: 123 });
    expect(verifyNowpaymentsSignature(shuffled, sig, IPN).ok).toBe(true);
  });

  it("accepts a signature made over the values as NOWPayments wrote them (1.0, an escaped slash), not rewritten", () => {
    const hmac = (text: string, secret = IPN) => createHmac("sha512", secret).update(text, "utf8").digest("hex");
    const wire = '{"price_amount":1.0,"payment_status":"finished","pay_address":"T\\/x","fee":{"serviceFee":0.50,"depositFee":0},"tags":["b","a"],"actually_paid":0.0}';
    const keptAsWritten = '{"actually_paid":0.0,"fee":{"depositFee":0,"serviceFee":0.50},"pay_address":"T\\/x","payment_status":"finished","price_amount":1.0,"tags":["b","a"]}';
    expect(verifyNowpaymentsSignature(wire, hmac(keptAsWritten), IPN)).toMatchObject({ ok: true });
    const arrayAsObject = keptAsWritten.replace('["b","a"]', '{"0":"b","1":"a"}');
    expect(verifyNowpaymentsSignature(wire, hmac(arrayAsObject), IPN).ok).toBe(true);
    expect(verifyNowpaymentsSignature(keptAsWritten, hmac(keptAsWritten), IPN).ok).toBe(true);
    expect(verifyNowpaymentsSignature(wire, hmac(keptAsWritten, "other"), IPN).ok).toBe(false);
    expect(verifyNowpaymentsSignature(wire.replace("finished", "waiting"), hmac(keptAsWritten), IPN).ok).toBe(false);
  });

  it("describes a turned-away notification without giving the secret away", () => {
    const secret = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
    const line = describeRejectedNotification(raw, "abc", secret);
    expect(line).toContain("32 chars");
    expect(line).toContain("Ab...45");
    expect(line).not.toContain(secret);
    expect(line).not.toContain("CdEfGhIjKl");
    expect(describeRejectedNotification("not json", null, "short")).toContain("signature missing");
  });

  it("refuses a changed body, a wrong secret, an upper-case or missing signature check and junk", () => {
    const sig = nowpaymentsSign(body, IPN);
    expect(verifyNowpaymentsSignature(raw.replace("finished", "waiting"), sig, IPN).ok).toBe(false);
    expect(verifyNowpaymentsSignature(raw, sig, "another-secret").ok).toBe(false);
    expect(verifyNowpaymentsSignature(raw, null, IPN).ok).toBe(false);
    expect(verifyNowpaymentsSignature(raw, "", IPN).ok).toBe(false);
    expect(verifyNowpaymentsSignature(raw, sig.slice(0, -2) + "00", IPN).ok).toBe(false);
    expect(verifyNowpaymentsSignature("not json", sig, IPN).ok).toBe(false);
    expect(verifyNowpaymentsSignature("[1,2]", sig, IPN).ok).toBe(false);
    expect(verifyNowpaymentsSignature(raw, sig.toUpperCase(), IPN).ok).toBe(true);
  });
});

describe("paying with crypto through NOWPayments", async () => {
  const { admin } = await people();
  let trader = (await people()).trader;
  beforeEach(async () => {
    trader = (await people()).trader;
    await settings(admin.id, { nowPayCurrency: "", nowCallbackBase: "", nowSandbox: false });
  });
  const plan = await cheapPlan();
  await settings(admin.id);
  const buy = async (fake: Fake, extra: { discountCode?: string; planId?: string } = {}) => {
    const r = await startPurchase(
      db,
      { userId: trader.id, planId: extra.planId ?? plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: ORIGIN, discountCode: extra.discountCode },
      { nowpayments: { fetchImpl: fake.fetchImpl } },
    );
    if (r.kind !== "redirect") throw new Error("expected a redirect");
    return r;
  };
  const opts = (fake: Fake) => ({ nowpayments: { fetchImpl: fake.fetchImpl } });

  it("opens an invoice in dollars with the order's own addresses and sends the payer to it", async () => {
    const fake = fakeNow();
    const r = await buy(fake);
    expect(r.url).toMatch(/^https:\/\/nowpayments\.io\/payment\/\?iid=\d+$/);
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0];
    expect(call).toMatchObject({ method: "POST", path: "invoice", key: KEY });
    expect(call.body).toMatchObject({
      price_amount: 49,
      price_currency: "usd",
      order_id: r.order.id,
      ipn_callback_url: `${ORIGIN}/api/payments/nowpayments`,
      success_url: `${ORIGIN}/dashboard/payments/${r.order.id}`,
      cancel_url: `${ORIGIN}/dashboard/payments/${r.order.id}`,
      partially_paid_url: `${ORIGIN}/dashboard/payments/${r.order.id}`,
    });
    expect(String(call.body?.order_description)).toMatch(/^Order [A-Z0-9]{8}$/);
    expect(call.body).not.toHaveProperty("pay_currency");
    const o = await orderOf(r.order.id);
    expect(o).toMatchObject({ status: "pending", paymentMethod: "nowpayments", gatewayRef: String([...fake.invoices.keys()][0]), gatewayUrl: r.url, gatewayAmountRial: null });
  });

  it("fixes the coin when the admin chose one, and charges the price after a discount", async () => {
    await settings(admin.id, { nowPayCurrency: "usdttrc20" });
    await createDiscountCode(db, admin.id, { code: "NOWTEN", kind: "percent", value: 10, maxUses: 5, validDays: 30, note: null });
    const fake = fakeNow();
    const r = await buy(fake, { discountCode: "NOWTEN" });
    expect(fake.calls[0].body).toMatchObject({ pay_currency: "usdttrc20", price_amount: 44.1 });
    expect(r.order.amountCents).toBe(4_410);
    await settings(admin.id, { nowPayCurrency: "" });
  });

  it("says plainly that a local site address will not do, and uses the admin's public webhook address instead", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    await expect(startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: "http://localhost:3000" }, o)).rejects.toThrow(/لوکال/);
    expect(fake.calls).toHaveLength(0);
    await settings(admin.id, { nowCallbackBase: "https://tunnel.example.com/" });
    const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: "http://localhost:3000" }, o);
    expect(r.kind).toBe("redirect");
    expect(fake.calls[0].body?.ipn_callback_url).toBe("https://tunnel.example.com/api/payments/nowpayments");
    await settings(admin.id, { nowCallbackBase: "" });
  });

  it("fails the order and gives the discount back when the invoice cannot be made", async () => {
    await createDiscountCode(db, admin.id, { code: "NOWFIVE", kind: "percent", value: 5, maxUses: 1, validDays: 30, note: null });
    const failing = async () => Response.json({ message: "bad request" }, { status: 400 });
    await expect(
      startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: ORIGIN, discountCode: "NOWFIVE" }, { nowpayments: { fetchImpl: failing } }),
    ).rejects.toThrow(/نپذیرفت/);
    const [code] = await db.select().from(discountCodes).where(eq(discountCodes.code, "NOWFIVE"));
    expect(code.usedCount).toBe(0);
    const mine = await db.select().from(orders).where(eq(orders.userId, trader.id));
    expect(mine.map((o) => o.status)).toEqual(["failed"]);
    const odd = async () => Response.json({ id: "../x", invoice_url: "http://insecure.example/pay" });
    await expect(startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: ORIGIN }, { nowpayments: { fetchImpl: odd } })).rejects.toThrow(/کامل نبود/);
  });

  it("asks nothing until a coin is chosen, then pays only when the inquiry says finished, once", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const r = await buy(fake);
    const invoiceId = [...fake.invoices.keys()][0];
    expect(await finishNowPaymentsPayment(db, r.order.id, o)).toMatchObject({ paid: false, state: "pending", chosen: false, message: "منتظر انتخاب ارز و واریز" });
    expect(fake.inquiries()).toBe(0);

    const p = fake.choose(invoiceId);
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) })).toMatchObject({ paid: false, state: "pending", chosen: true });
    expect((await orderOf(r.order.id)).gatewayTracking).toMatch(new RegExp(`^${p.payment_id}\\|waiting\\|\\d+$`));

    fake.set(p, { payment_status: "confirming", actually_paid: 49.2 });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) })).toMatchObject({ paid: false, state: "pending", message: expect.stringContaining("تأیید شبکه") });
    expect(await statusOf(r.order.id)).toBe("pending");

    fake.set(p, { payment_status: "finished", payin_hash: "0xabc123" });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) })).toEqual({ paid: true, orderId: r.order.id });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) })).toEqual({ paid: true, orderId: r.order.id });
    expect(await finishPayment(db, r.order.id)).toEqual({ paid: true, orderId: r.order.id });
    const order = await orderOf(r.order.id);
    expect(order).toMatchObject({ status: "paid", paymentRef: String(p.payment_id), gatewayTracking: "0xabc123" });
    const accounts = await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, r.order.id));
    expect(accounts).toHaveLength(1);
    expect(accounts[0].phase).toBe("phase1");
    expect(await paidOrderPath(db, r.order.id)).toBe(`/dashboard?purchased=${r.order.id}`);
  });

  it("asks NOWPayments at most twice a minute for a payer's page, reading the recorded status in between", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const r = await buy(fake);
    const p = fake.choose([...fake.invoices.keys()][0]);
    const t0 = new Date();
    await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id), now: t0 });
    expect(fake.inquiries()).toBe(1);
    for (const s of [5, 10, 20]) expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, now: new Date(+t0 + s * 1000) })).toMatchObject({ state: "pending", chosen: true });
    expect(fake.inquiries()).toBe(1);
    fake.set(p, { payment_status: "confirming" });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, now: new Date(+t0 + 31_000) })).toMatchObject({ message: expect.stringContaining("تأیید شبکه") });
    expect(fake.inquiries()).toBe(2);
    await finishNowPaymentsPayment(db, r.order.id, { ...o, now: new Date(+t0 + 32_000), fresh: true });
    expect(fake.inquiries()).toBe(3);
  });

  it("does not deliver a partial payment, and tells the admin", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const r = await buy(fake);
    const p = fake.choose([...fake.invoices.keys()][0], { payment_status: "partially_paid", actually_paid: 40 });
    const result = await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) });
    expect(result).toMatchObject({ paid: false, state: "error", message: expect.stringContaining("کمتر از مبلغ فاکتور") });
    await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) });
    expect((await notes(r.order.id)).filter((a) => a === "order.partially_paid")).toHaveLength(1);
    expect(await statusOf(r.order.id)).toBe("pending");
    expect(await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, r.order.id))).toHaveLength(0);
  });

  it("refuses a finished payment for another amount or currency", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const r = await buy(fake);
    const inv = [...fake.invoices.keys()][0];
    const cheap = fake.choose(inv, { payment_status: "finished", price_amount: 4.9 });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(cheap.payment_id) })).toMatchObject({ paid: false, state: "error" });
    const euro = fake.choose(inv, { payment_status: "finished", price_currency: "eur" });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(euro.payment_id) })).toMatchObject({ paid: false, state: "error" });
    expect(await statusOf(r.order.id)).toBe("pending");
    expect(await notes(r.order.id)).toContain("order.amount_mismatch");
    const right = fake.choose(inv, { payment_status: "finished", price_amount: 49.0 });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(right.payment_id) })).toMatchObject({ paid: true });
  });

  it("rejects a notification that points at a payment of another order or another invoice", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const a = await buy(fake);
    const b = await buy(fake);
    const [invA, invB] = [...fake.invoices.keys()];
    const paidB = fake.choose(invB, { payment_status: "finished" });
    expect(await finishNowPaymentsPayment(db, a.order.id, { ...o, paymentId: String(paidB.payment_id) })).toMatchObject({ paid: false, state: "error" });
    expect(await statusOf(a.order.id)).toBe("pending");
    expect(await notes(a.order.id)).toContain("order.payment_mismatch");
    const wrongInvoice = fake.choose(invA, { payment_status: "finished", invoice_id: "999" });
    expect(await finishNowPaymentsPayment(db, a.order.id, { ...o, paymentId: String(wrongInvoice.payment_id) })).toMatchObject({ paid: false, state: "error" });
    expect(await statusOf(a.order.id)).toBe("pending");
    expect(await finishNowPaymentsPayment(db, b.order.id, { ...o, paymentId: String(paidB.payment_id) })).toMatchObject({ paid: true });
  });

  it("does not deliver a repeat deposit to an earlier payment's address, nor a second payment for a paid order", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const r = await buy(fake);
    const inv = [...fake.invoices.keys()][0];
    const repeat = fake.choose(inv, { payment_status: "finished", parent_payment_id: 123456 });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(repeat.payment_id) })).toMatchObject({ paid: false, state: "error" });
    expect(await statusOf(r.order.id)).toBe("pending");
    expect(await notes(r.order.id)).toContain("order.extra_payment");

    const first = fake.choose(inv, { payment_status: "finished" });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(first.payment_id) })).toMatchObject({ paid: true });
    const second = fake.choose(inv, { payment_status: "finished" });
    await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(second.payment_id) });
    await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(second.payment_id) });
    expect((await notes(r.order.id)).filter((a) => a === "order.extra_payment")).toHaveLength(2);
    expect(await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, r.order.id))).toHaveLength(1);
  });

  it("cancels the order and gives the discount back when the payment expires or fails", async () => {
    await createDiscountCode(db, admin.id, { code: "NOWEXP", kind: "percent", value: 10, maxUses: 3, validDays: 30, note: null });
    for (const end of ["expired", "failed", "refunded"] as const) {
      const fake = fakeNow();
      const o = opts(fake);
      const r = await buy(fake, { discountCode: "NOWEXP" });
      const p = fake.choose([...fake.invoices.keys()][0]);
      await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) });
      fake.set(p, { payment_status: end });
      const result = await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) });
      expect(result).toMatchObject({ paid: false, state: end === "expired" ? "expired" : "failed" });
      expect(await statusOf(r.order.id)).toBe("failed");
      expect(await finishNowPaymentsPayment(db, r.order.id, o)).toMatchObject({ paid: false, state: "failed" });
    }
    const [code] = await db.select().from(discountCodes).where(eq(discountCodes.code, "NOWEXP"));
    expect(code.usedCount).toBe(0);
  });

  it("follows the newest payment: an older one expiring after the payer chose another coin cancels nothing", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const r = await buy(fake);
    const inv = [...fake.invoices.keys()][0];
    const btc = fake.choose(inv, { pay_currency: "btc" });
    await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(btc.payment_id) });
    const trx = fake.choose(inv, { pay_currency: "trx" });
    await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(trx.payment_id) });
    expect((await orderOf(r.order.id)).gatewayTracking).toMatch(new RegExp(`^${trx.payment_id}\\|`));
    fake.set(btc, { payment_status: "expired" });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(btc.payment_id) })).toMatchObject({ paid: false, state: "pending" });
    expect(await statusOf(r.order.id)).toBe("pending");
    fake.set(trx, { payment_status: "finished" });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(trx.payment_id) })).toMatchObject({ paid: true });
  });

  it("does not lose a payment made after cancelling: the purchase goes through, but not for another amount", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const r = await buy(fake);
    const inv = [...fake.invoices.keys()][0];
    const p = fake.choose(inv);
    await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) });
    expect(await cancelNowPaymentsPayment(db, { orderId: r.order.id, userId: trader.id }, o)).toMatchObject({ paid: false, state: "failed" });
    expect(await statusOf(r.order.id)).toBe("failed");
    fake.set(p, { payment_status: "finished" });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) })).toEqual({ paid: true, orderId: r.order.id });
    expect(await statusOf(r.order.id)).toBe("paid");
    expect(await notes(r.order.id)).toContain("order.paid_after_cancel");
    expect(await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, r.order.id))).toHaveLength(1);

    const other = await buy(fake);
    const q = fake.choose([...fake.invoices.keys()][1]);
    await finishNowPaymentsPayment(db, other.order.id, { ...o, paymentId: String(q.payment_id) });
    await cancelNowPaymentsPayment(db, { orderId: other.order.id, userId: trader.id }, o);
    fake.set(q, { payment_status: "finished", price_amount: 1 });
    expect(await finishNowPaymentsPayment(db, other.order.id, { ...o, paymentId: String(q.payment_id) })).toMatchObject({ paid: false, state: "error" });
    expect(await statusOf(other.order.id)).toBe("failed");
  });

  it("works for a target challenge too", async () => {
    const target = await cheapPlan("target");
    const fake = fakeNow();
    const o = opts(fake);
    const r = await buy(fake, { planId: target.id });
    const p = fake.choose([...fake.invoices.keys()][0], { payment_status: "finished" });
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...o, paymentId: String(p.payment_id) })).toMatchObject({ paid: true });
    const [account] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, r.order.id));
    expect(account.phase).toBe("target1");
    expect(await paidOrderPath(db, r.order.id)).toBe(`/dashboard/target?purchased=${r.order.id}`);
  });

  it("is told a payment is not found only for orders it made, and fails loudly when NOWPayments cannot be asked", async () => {
    const fake = fakeNow();
    expect(await finishPayment(db, "no-such-order")).toMatchObject({ paid: false, state: "error" });
    const r = await buy(fake);
    const p = fake.choose([...fake.invoices.keys()][0]);
    const broken = async () => {
      throw new TypeError("fetch failed");
    };
    await expect(finishNowPaymentsPayment(db, r.order.id, { nowpayments: { fetchImpl: broken }, paymentId: String(p.payment_id) })).rejects.toThrow(/ارتباط/);
    expect(await finishNowPaymentsPayment(db, r.order.id, { ...opts(fake), paymentId: "424242" })).toMatchObject({ paid: false, state: "error", retry: true });
    expect(await statusOf(r.order.id)).toBe("pending");
  });
});

describe("cancelling a crypto payment", async () => {
  const { admin, trader } = await people();
  const plan = await cheapPlan();
  await settings(admin.id);
  const buy = async (fake: Fake) => {
    const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: ORIGIN }, { nowpayments: { fetchImpl: fake.fetchImpl } });
    if (r.kind !== "redirect") throw new Error();
    return r.order;
  };
  const opts = (fake: Fake) => ({ nowpayments: { fetchImpl: fake.fetchImpl } });

  it("cancels the order when the payer gives up before choosing a coin, and the link is not offered again", async () => {
    const fake = fakeNow();
    const order = await buy(fake);
    await expect(cancelNowPaymentsPayment(db, { orderId: order.id, userId: admin.id }, opts(fake))).rejects.toThrow(/پیدا نشد/);
    expect(await cancelPayment(db, { orderId: order.id, userId: trader.id })).toMatchObject({ paid: false, state: "failed" });
    expect(await statusOf(order.id)).toBe("failed");
    expect(await finishPayment(db, order.id)).toMatchObject({ paid: false, state: "failed", message: expect.stringContaining("لغو") });
  });

  it("confirms instead when the payment is already finished, and refuses while the network is confirming", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const order = await buy(fake);
    const p = fake.choose([...fake.invoices.keys()][0], { payment_status: "confirming" });
    await finishNowPaymentsPayment(db, order.id, { ...o, paymentId: String(p.payment_id) });
    const refused = await cancelNowPaymentsPayment(db, { orderId: order.id, userId: trader.id }, o);
    expect(refused).toMatchObject({ paid: false, state: "error", message: expect.stringContaining("لغو") });
    expect(await statusOf(order.id)).toBe("pending");
    fake.set(p, { payment_status: "finished" });
    expect(await cancelNowPaymentsPayment(db, { orderId: order.id, userId: trader.id }, o)).toEqual({ paid: true, orderId: order.id });
    expect(await statusOf(order.id)).toBe("paid");
  });

  it("cancels a payment that is only waiting for its deposit", async () => {
    const fake = fakeNow();
    const o = opts(fake);
    const order = await buy(fake);
    const p = fake.choose([...fake.invoices.keys()][0]);
    await finishNowPaymentsPayment(db, order.id, { ...o, paymentId: String(p.payment_id) });
    expect(await cancelNowPaymentsPayment(db, { orderId: order.id, userId: trader.id }, o)).toMatchObject({ paid: false, state: "failed" });
    expect(await statusOf(order.id)).toBe("failed");
  });
});

describe("how many challenges a person may be paying for", async () => {
  const { admin, trader } = await people();
  const plan = await cheapPlan();
  await settings(admin.id);

  it("counts a crypto payment in progress for a day, where a rial gateway's counts for two hours", async () => {
    const fake = fakeNow();
    const bought = [];
    for (let i = 0; i < 4; i++) {
      const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: ORIGIN }, { nowpayments: { fetchImpl: fake.fetchImpl } });
      bought.push(r.order);
    }
    expect(await challengeLimitReason(db, trader.id)).toMatch(/۴ پرداخت در جریان/);
    await expect(
      startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: ORIGIN }, { nowpayments: { fetchImpl: fake.fetchImpl } }),
    ).rejects.toThrow(/حداکثر ۴ حساب چالش فعال/);
    await db.update(orders).set({ createdAt: new Date(Date.now() - 3 * 3_600_000) }).where(eq(orders.id, bought[0].id));
    expect(await challengeLimitReason(db, trader.id)).not.toBeNull();
    await db.update(orders).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(orders.id, bought[0].id));
    expect(await challengeLimitReason(db, trader.id)).toBeNull();
    void A_DAY;
  });
});

describe("a tournament entry paid with crypto", async () => {
  const { admin, trader } = await people();
  await settings(admin.id);
  const crit = (on: Record<string, number>) => ({
    ...Object.fromEntries(NUMBER_CRITERIA.map((k) => [k, on[k] ?? ""])),
    requireClean: true,
    off: NUMBER_CRITERIA.filter((k) => !(k in on)),
  });
  const id = await saveTournament(
    db,
    null,
    {
      name: "Trade Jackpot کریپتو",
      description: "",
      startsAt: new Date(Date.now() + 3_600_000),
      endsAt: new Date(Date.now() + 30 * 86_400_000),
      registrationEndsAt: null,
      startingBalance: "10000",
      leverage: "1:100",
      entryFee: "25",
      maxEntries: "",
      jackpotBase: "1000",
      secondaryBase: "100",
      jackpotCarry: "0",
      secondaryCarry: "0",
      jackpotFeePct: "20",
      secondaryFeePct: "30",
      carriedFromId: null,
      rules: { ...DEFAULT_RULES, jackpot: crit({ minProfitPct: 20 }), secondary: crit({ minProfitPct: 5 }), secondarySplits: ["100"], perks: [] },
    } as never,
    admin.id,
  );
  await openTournament(db, id, admin.id);

  it("joins once the payment is finished, blocks a second try while a coin's payment is going, and lets an unchosen one go", async () => {
    const fake = fakeNow();
    const o = { nowpayments: { fetchImpl: fake.fetchImpl } };
    const join = (now = new Date()) => joinTournament(db, { userId: trader.id, tournamentId: id, acceptRules: true, paymentMethod: "nowpayments", origin: ORIGIN }, o, now);

    const first = await join();
    expect(first.kind).toBe("redirect");
    expect(fake.calls[0].body).toMatchObject({ price_amount: 25, price_currency: "usd" });
    await expect(join()).rejects.toThrow(/در جریان/);

    const second = await join(new Date(Date.now() + 66 * 60_000));
    expect(second.kind).toBe("redirect");
    expect(await statusOf(first.order.id)).toBe("failed");

    const [, invB] = [...fake.invoices.keys()];
    const p = fake.choose(invB, { payment_status: "confirming" });
    await finishNowPaymentsPayment(db, second.order.id, { ...o, paymentId: String(p.payment_id) });
    await expect(join(new Date(Date.now() + 200 * 60_000))).rejects.toThrow(/هنوز در جریان/);

    fake.set(p, { payment_status: "finished" });
    expect(await finishNowPaymentsPayment(db, second.order.id, { ...o, paymentId: String(p.payment_id) })).toMatchObject({ paid: true });
    const [entry] = await db.select().from(tournamentEntries).where(eq(tournamentEntries.orderId, second.order.id));
    expect(entry.status).toBe("active");
    expect(await paidOrderPath(db, second.order.id)).toBe(`/dashboard/tournaments/${id}?joined=1`);
    await expect(join(new Date(Date.now() + 300 * 60_000))).rejects.toThrow(/قبلاً/);

    const [invA] = [...fake.invoices.keys()];
    const late = fake.choose(invA, { payment_status: "finished" });
    expect(await finishNowPaymentsPayment(db, first.order.id, { ...o, paymentId: String(late.payment_id) })).toMatchObject({ paid: false, state: "error" });
    expect(await statusOf(first.order.id)).toBe("failed");
    const [note] = await db.select().from(activity).where(eq(activity.entityId, first.order.id));
    expect(note).toMatchObject({ action: "order.paid_after_cancel" });
    expect(note.summary).toContain("بازپرداخت");
  });
});

describe("the notification address", async () => {
  const { admin } = await people();
  const plan = await cheapPlan();
  let trader = (await people()).trader;
  beforeEach(async () => {
    trader = (await people()).trader;
    await settings(admin.id);
  });
  afterEach(() => vi.unstubAllGlobals());

  const notify = (body: Record<string, unknown>, over: { secret?: string; signature?: string | null; raw?: string; headers?: Record<string, string> } = {}) => {
    const raw = over.raw ?? JSON.stringify(body);
    const signature = over.signature === undefined ? nowpaymentsSign(body, over.secret ?? IPN) : over.signature;
    return ipnPost(new Request(`${ORIGIN}/api/payments/nowpayments`, { method: "POST", body: raw, headers: { "content-type": "application/json", ...(signature ? { "x-nowpayments-sig": signature } : {}), ...over.headers } }));
  };
  const started = async (fake: Fake) => {
    const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "nowpayments", origin: ORIGIN }, { nowpayments: { fetchImpl: fake.fetchImpl } });
    if (r.kind !== "redirect") throw new Error();
    return r.order;
  };

  it("pays the order after a signed notification that NOWPayments then confirms", async () => {
    const fake = fakeNow();
    const order = await started(fake);
    const p = fake.choose([...fake.invoices.keys()][0], { payment_status: "finished", payin_hash: "0xfeed" });
    vi.stubGlobal("fetch", fake.fetchImpl);
    const res = await notify(p);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, paid: true });
    expect(await orderOf(order.id)).toMatchObject({ status: "paid", paymentRef: String(p.payment_id), gatewayTracking: "0xfeed" });
    expect((await notify(p)).status).toBe(200);
    expect(await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, order.id))).toHaveLength(1);
  });

  it("does not take a signed notification's word for it: the order is paid only on NOWPayments' own answer", async () => {
    const fake = fakeNow();
    const order = await started(fake);
    const p = fake.choose([...fake.invoices.keys()][0], { payment_status: "waiting" });
    vi.stubGlobal("fetch", fake.fetchImpl);
    const res = await notify({ ...p, payment_status: "finished" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, paid: false });
    expect(await statusOf(order.id)).toBe("pending");
  });

  it("turns away a missing or wrong signature without asking NOWPayments anything", async () => {
    const fake = fakeNow();
    const order = await started(fake);
    const p = fake.choose([...fake.invoices.keys()][0], { payment_status: "finished" });
    const spy = vi.fn(fake.fetchImpl);
    vi.stubGlobal("fetch", spy);
    expect((await notify(p, { signature: null })).status).toBe(403);
    expect((await notify(p, { secret: "not-the-secret" })).status).toBe(403);
    expect((await notify(p, { raw: JSON.stringify({ ...p, payment_status: "waiting" }), signature: nowpaymentsSign(p, IPN) })).status).toBe(403);
    expect(spy).not.toHaveBeenCalled();
    expect(await statusOf(order.id)).toBe("pending");
  });

  it("refuses a body that is too large, and answers 503 when the gateway is not set up", async () => {
    const big = JSON.stringify({ payment_id: 1, padding: "x".repeat(70 * 1024) });
    expect((await notify({}, { raw: big, signature: "whatever" })).status).toBe(413);
    expect((await notify({}, { raw: "{}", signature: "whatever", headers: { "content-length": String(200 * 1024) } })).status).toBe(413);
    await db.delete(siteSettings).where(eq(siteSettings.key, "payments"));
    expect((await notify({ payment_id: 1, order_id: "x" })).status).toBe(503);
  });

  it("ignores a signed notification that is not about one of this site's orders", async () => {
    const fake = fakeNow();
    const spy = vi.fn(fake.fetchImpl);
    vi.stubGlobal("fetch", spy);
    const res = await notify({ payment_id: 777, payment_status: "finished", order_id: "somebody-elses-order" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, ignored: true });
    expect((await notify({ payment_id: 777, payment_status: "finished" })).status).toBe(200);
    expect(spy).not.toHaveBeenCalled();
  });

  it("answers 500 when NOWPayments cannot be asked, so it sends the notification again", async () => {
    const fake = fakeNow();
    const order = await started(fake);
    const p = fake.choose([...fake.invoices.keys()][0], { payment_status: "finished" });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect((await notify(p)).status).toBe(500);
    vi.stubGlobal("fetch", fake.fetchImpl);
    expect((await notify({ ...p, payment_id: 31337 })).status).toBe(500);
    expect(await statusOf(order.id)).toBe("pending");
    expect((await notify(p)).status).toBe(200);
    expect(await statusOf(order.id)).toBe("paid");
  });
});
