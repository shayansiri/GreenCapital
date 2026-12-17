import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { discountCodes, orders, plans, siteSettings, tradingAccounts, users } from "@/server/db/schema";
import { paystarCreate, paystarVerify } from "@/server/paystar";
import { finishPaystarPayment, paymentOptions, purchaseChallenge, rialFor, startPurchase } from "@/server/services/orders";
import { getSiteSettings, saveSiteSettings } from "@/server/services/site-settings";
import { createDiscountCode } from "@/server/services/discounts";
import { FIRST_AUTO_LOGIN, revealPassword } from "@/server/services/accounts";

const GATEWAY = "gw-123";
const KEY = "sign-key-xyz";
const hmac = (msg: string) => createHmac("sha512", KEY).update(msg).digest("hex");

function fakePaystar(opts: { verifyStatus?: number; verifyPrice?: (amount: number) => number; acceptOnlyShortVerifySign?: boolean } = {}) {
  const calls: { path: string; body: Record<string, unknown>; auth: string | null }[] = [];
  const created = new Map<string, number>();
  let n = 0;
  const fetchImpl = async (url: string, init: RequestInit) => {
    const path = url.replace("https://core.paystar.ir/api/pardakht/", "");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    const auth = new Headers(init.headers).get("authorization");
    calls.push({ path, body, auth });
    if (auth !== `Bearer ${GATEWAY}`) return Response.json({ status: -2, message: "درگاه فعال نیست" });
    if (path === "create") {
      if (body.sign !== hmac(`${body.amount}#${body.order_id}#${body.callback}`)) return Response.json({ status: -1, message: "bad sign" });
      const ref = `REF${++n}`;
      created.set(ref, Number(body.amount));
      return Response.json({ status: 1, message: "ok", data: { token: `TOKEN${n}`, ref_num: ref, order_id: body.order_id, payment_amount: body.amount } });
    }
    if (path === "verify") {
      const amount = Number(body.amount);
      const long = hmac(`${amount}#${body.ref_num}#6037-XXXX-1234#TRK9`);
      const short = hmac(`${amount}#${body.ref_num}`);
      const good = opts.acceptOnlyShortVerifySign ? body.sign === short : body.sign === long;
      if (!good) return Response.json({ status: -7, message: "پارامترهای ارسال شده نامعتبر است" });
      if (opts.verifyStatus && opts.verifyStatus !== 1) return Response.json({ status: opts.verifyStatus, message: "x" });
      return Response.json({ status: 1, message: "ok", data: { price: opts.verifyPrice ? opts.verifyPrice(amount) : amount, ref_num: body.ref_num, card_number: "6037-XXXX-1234" } });
    }
    return Response.json({ status: -1 }, { status: 404 });
  };
  return { calls, fetchImpl, created };
}

let seq = 0;
async function setup() {
  seq++;
  const [admin] = await db.insert(users).values({ name: `a${seq}`, email: `a${seq}@paystar.test`, passwordHash: "x", role: "admin" }).returning();
  const [trader] = await db.insert(users).values({ name: `t${seq}`, email: `t${seq}@paystar.test`, passwordHash: "x", phone: "09120000000" }).returning();
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش ۱۰۰ هزار دلاری", accountSize: 100_000, priceCents: 49_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
    .returning();
  return { admin, trader, plan };
}

const settings = (adminId: string, over: Partial<Parameters<typeof saveSiteSettings>[2]> = {}) =>
  saveSiteSettings(db, adminId, { autoPhase1: true, demo: false, paystarEnabled: true, gatewayId: GATEWAY, signKey: KEY, tomanPerUsd: 85_000, ...over });

beforeEach(async () => {
  await db.delete(siteSettings);
});

describe("PayStar client", () => {
  it("signs a payment request and returns PayStar's page for it", async () => {
    const fake = fakePaystar();
    const r = await paystarCreate({ gatewayId: GATEWAY, signKey: KEY, fetchImpl: fake.fetchImpl }, { amountRial: 424_150_000, orderId: "o-1", callback: "https://site.test/api/payments/paystar" });
    expect(r).toEqual({ token: "TOKEN1", refNum: "REF1", url: "https://core.paystar.ir/api/pardakht/payment?token=TOKEN1" });
    expect(fake.calls[0].body).toMatchObject({ amount: 424_150_000, order_id: "o-1", sign: hmac("424150000#o-1#https://site.test/api/payments/paystar") });
    await expect(paystarCreate({ gatewayId: "wrong", signKey: KEY, fetchImpl: fake.fetchImpl }, { amountRial: 10_000, orderId: "o", callback: "c" })).rejects.toThrow("نپذیرفت");
    await expect(paystarCreate({ gatewayId: GATEWAY, signKey: KEY, fetchImpl: fake.fetchImpl }, { amountRial: 100, orderId: "o", callback: "c" })).rejects.toThrow("حداقل");
  });

  it("verifies with the documented signature, and with amount#ref_num where only that is accepted", async () => {
    const cfg = { gatewayId: GATEWAY, signKey: KEY };
    const documented = fakePaystar();
    expect(await paystarVerify({ ...cfg, fetchImpl: documented.fetchImpl }, { amountRial: 50_000, refNum: "REF1", cardNumber: "6037-XXXX-1234", trackingCode: "TRK9" })).toMatchObject({
      ok: true,
      priceRial: 50_000,
    });
    expect(documented.calls).toHaveLength(1);
    expect(documented.calls[0].body.sign).toBe(hmac("50000#REF1#6037-XXXX-1234#TRK9"));

    const short = fakePaystar({ acceptOnlyShortVerifySign: true });
    expect(await paystarVerify({ ...cfg, fetchImpl: short.fetchImpl }, { amountRial: 50_000, refNum: "REF1", cardNumber: "6037-XXXX-1234", trackingCode: "TRK9" })).toMatchObject({ ok: true });
    expect(short.calls.map((c) => c.body.sign)).toEqual([hmac("50000#REF1#6037-XXXX-1234#TRK9"), hmac("50000#REF1")]);

    const refused = fakePaystar({ verifyStatus: -9 });
    expect(await paystarVerify({ ...cfg, fetchImpl: refused.fetchImpl }, { amountRial: 50_000, refNum: "REF1", cardNumber: "6037-XXXX-1234", trackingCode: "TRK9" })).toMatchObject({ ok: false, status: "-9" });
    const again = fakePaystar({ verifyStatus: -6 });
    expect(await paystarVerify({ ...cfg, fetchImpl: again.fetchImpl }, { amountRial: 50_000, refNum: "REF1", cardNumber: "6037-XXXX-1234", trackingCode: "TRK9" })).toMatchObject({ ok: true, alreadyVerified: true });
  });
});

describe("buying with PayStar", () => {
  it("pays an order only when PayStar confirms it, opening one delivered Phase 1 account", async () => {
    const { admin, trader, plan } = await setup();
    await settings(admin.id);
    const fake = fakePaystar();
    expect(paymentOptions(await getSiteSettings(db)).map((m) => [m.id, m.label])).toEqual([["paystar", "درگاه پرداخت ریالی"]]);

    const started = await startPurchase(
      db,
      { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "paystar", origin: "https://site.test/" },
      { paystar: { fetchImpl: fake.fetchImpl } },
    );
    expect(started.kind).toBe("redirect");
    if (started.kind !== "redirect") return;
    expect(started.url).toContain("/payment?token=TOKEN");
    expect(started.order).toMatchObject({ status: "pending", gatewayAmountRial: rialFor(49_900, 85_000) });
    expect(started.order.gatewayAmountRial).toBe(424_150_000);
    expect(fake.calls[0].body).toMatchObject({ callback: "https://site.test/api/payments/paystar", mail: trader.email, phone: "09120000000" });
    const ref = started.order.gatewayRef!;
    const back = (q: Record<string, string>) => finishPaystarPayment(db, { order_id: started.order.id, ref_num: ref, status: "1", card_number: "6037-XXXX-1234", tracking_code: "TRK9", ...q }, { paystar: { fetchImpl: fake.fetchImpl } });

    expect(await back({ ref_num: "REF999" })).toMatchObject({ ok: false });
    expect((await db.select().from(orders).where(eq(orders.id, started.order.id)))[0].status).toBe("pending");

    expect(await back({})).toEqual({ ok: true, orderId: started.order.id });
    const [paid] = await db.select().from(orders).where(eq(orders.id, started.order.id));
    expect(paid).toMatchObject({ status: "paid", paymentRef: "TRK9", gatewayCard: "6037-XXXX-1234", gatewayTracking: "TRK9" });
    const accounts = await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, started.order.id));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ phase: "phase1", status: "active", server: "GreenCapital-Live", balanceCents: 100_000_00 });
    expect(Number(accounts[0].login)).toBeGreaterThanOrEqual(FIRST_AUTO_LOGIN);
    expect(revealPassword(accounts[0])).toMatch(/^[A-Za-z2-9]{10}$/);

    expect(await back({})).toEqual({ ok: true, orderId: started.order.id });
    expect(await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, started.order.id))).toHaveLength(1);
  });

  it("fails a cancelled or unconfirmed payment and gives its discount code back", async () => {
    const { admin, trader, plan } = await setup();
    await settings(admin.id);
    const code = await createDiscountCode(db, admin.id, { code: `PS${seq}`, kind: "percent", value: 10, maxUses: 1, validDays: null, note: "" });
    const fake = fakePaystar();
    const buy = () =>
      startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "paystar", origin: "https://site.test", discountCode: code.code }, { paystar: { fetchImpl: fake.fetchImpl } });

    const first = await buy();
    if (first.kind !== "redirect") throw new Error("expected a redirect");
    expect(first.order.gatewayAmountRial).toBe(rialFor(44_910, 85_000));
    expect(await finishPaystarPayment(db, { order_id: first.order.id, ref_num: first.order.gatewayRef!, status: "-99" })).toMatchObject({ ok: false });
    expect((await db.select().from(orders).where(eq(orders.id, first.order.id)))[0].status).toBe("failed");
    expect((await db.select().from(discountCodes).where(eq(discountCodes.id, code.id)))[0].usedCount).toBe(0);

    const second = await buy();
    if (second.kind !== "redirect") throw new Error("expected a redirect");
    const refused = fakePaystar({ verifyStatus: -9 });
    const r = await finishPaystarPayment(db, { order_id: second.order.id, ref_num: second.order.gatewayRef!, status: "1", card_number: "6037-XXXX-1234", tracking_code: "TRK9" }, { paystar: { fetchImpl: refused.fetchImpl } });
    expect(r).toMatchObject({ ok: false });
    expect((await db.select().from(orders).where(eq(orders.id, second.order.id)))[0].status).toBe("failed");
    expect(await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, second.order.id))).toEqual([]);

    const third = await buy();
    if (third.kind !== "redirect") throw new Error("expected a redirect");
    const short = fakePaystar({ verifyPrice: () => 10_000 });
    expect(await finishPaystarPayment(db, { order_id: third.order.id, ref_num: third.order.gatewayRef!, status: "1", card_number: "6037-XXXX-1234", tracking_code: "TRK9" }, { paystar: { fetchImpl: short.fetchImpl } })).toMatchObject({ ok: false });
    expect((await db.select().from(orders).where(eq(orders.id, third.order.id)))[0].status).toBe("pending");
  });
});

describe("payment and delivery settings", () => {
  it("keeps the sign key encrypted, keeps it when left blank, and refuses incomplete set-ups", async () => {
    const { admin } = await setup();
    await expect(settings(admin.id, { signKey: "" })).rejects.toThrow("کلید امضا");
    await expect(settings(admin.id, { gatewayId: "" })).rejects.toThrow("شناسه درگاه");
    await expect(settings(admin.id, { tomanPerUsd: 0 })).rejects.toThrow("نرخ دلار");
    await expect(settings(admin.id, { paystarEnabled: false, demo: false })).rejects.toThrow("دست‌کم یک روش");
    await settings(admin.id);
    const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, "payments"));
    expect(row.value).not.toContain(KEY);
    await settings(admin.id, { signKey: "", tomanPerUsd: 90_000 });
    const s = await getSiteSettings(db);
    expect(s.payments.paystar).toMatchObject({ enabled: true, gatewayId: GATEWAY, tomanPerUsd: 90_000 });
    expect(s.payments.paystar.signKeyEnc).toBeTruthy();
    await settings(admin.id, { demo: true });
    expect(paymentOptions(await getSiteSettings(db)).map((m) => m.id)).toEqual(["paystar", "usdt_trc20"]);
  });

  it("delivers Phase 1 accounts with the next free account numbers when automatic delivery is on", async () => {
    const { admin, trader, plan } = await setup();
    await settings(admin.id, { paystarEnabled: false, demo: true, autoPhase1: true });
    const buy = () => purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
    const a = await buy();
    const b = await buy();
    expect(a.account.status).toBe("active");
    expect(Number(b.account.login)).toBe(Number(a.account.login) + 1);
    const [stored] = await db.select().from(tradingAccounts).where(and(eq(tradingAccounts.id, b.account.id)));
    expect(stored).toMatchObject({ status: "active", login: b.account.login });
    expect(revealPassword(stored)).toHaveLength(10);

    await settings(admin.id, { paystarEnabled: false, demo: true, autoPhase1: false });
    expect((await buy()).account.status).toBe("awaiting_credentials");
  });
});
