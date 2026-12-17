import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, orders, plans, siteSettings, tournamentEntries, tradingAccounts, users } from "@/server/db/schema";
import {
  cancelTetraminatorPayment,
  finishTetraminatorPayment,
  paidOrderPath,
  paymentOptions,
  startPurchase,
  tetraminatorCallbackUrl,
  tetraminatorCallbackValid,
  tomanFor,
} from "@/server/services/orders";
import { getSiteSettings, saveSiteSettings, tetraminatorCredentials } from "@/server/services/site-settings";
import { joinTournament, openTournament, saveTournament } from "@/server/services/tournaments";
import { isLocalAddress, tetraminatorTest } from "@/server/tetraminator";
import { DEFAULT_RULES, NUMBER_CRITERIA } from "@/lib/tournament";

const KEY = "tetra-key-abc";
const BASE = "https://api.tetraminator.com/v1";
const ORIGIN = "https://greencapital.example";

function fakeTetraminator() {
  const invoices = new Map<string, { price: number; callback: string; paid: boolean; reportAmount?: number; status?: string }>();
  const calls: { method: string; path: string; key: string | null; body: Record<string, unknown> | null }[] = [];
  let n = 0;
  const fetchImpl = async (url: string, init: RequestInit) => {
    const path = url.replace(`${BASE}/`, "");
    const key = new Headers(init.headers).get("x-api-key");
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ method: String(init.method), path, key, body });
    if (!key) return Response.json({ message: "no key" }, { status: 401 });
    if (key !== KEY) return Response.json({ message: "bad key" }, { status: 403 });
    if (path === "invoice/create") {
      const price = Number(body?.price);
      if (!Number.isInteger(price) || price < 50_000 || price > 10_000_000) return Response.json({ message: "out of range" }, { status: 400 });
      const payId = `pay${++n}`;
      invoices.set(payId, { price, callback: String(body?.callback_url), paid: false });
      return Response.json(
        {
          status: true,
          message: "Invoice created successfully",
          pay_id: payId,
          url: `https://t.me/tetraminator_bot/pay?startapp=choice-${payId}`,
          payment_link: `https://t.me/tetraminator_bot?start=pay_${payId}`,
          mini_app_link: `https://t.me/tetraminator_bot/pay?startapp=${payId}`,
          gateway_link: `https://t.me/tetraminator_bot/pay?startapp=bank-${payId}`,
        },
        { status: 201 },
      );
    }
    const m = /^payment\/inquiry\/(.+)$/.exec(path);
    if (m) {
      const inv = invoices.get(decodeURIComponent(m[1]));
      if (!inv) return Response.json({ message: "not found" }, { status: 404 });
      return Response.json({ status: inv.paid, payment_status: inv.paid ? "paid" : (inv.status ?? "pending"), pay_id: m[1], amount: inv.reportAmount ?? inv.price });
    }
    return Response.json({}, { status: 404 });
  };
  return {
    fetchImpl,
    invoices,
    calls,
    pay: (payId: string) => (invoices.get(payId)!.paid = true),
    cancel: (payId: string) => (invoices.get(payId)!.status = "canceled"),
  };
}

let seq = 0;
async function people() {
  seq++;
  const [admin] = await db.insert(users).values({ name: `a${seq}`, email: `a${seq}@tetra.test`, passwordHash: "x", role: "admin" }).returning();
  const [trader] = await db.insert(users).values({ name: `t${seq}`, email: `t${seq}@tetra.test`, passwordHash: "x" }).returning();
  return { admin, trader };
}

async function cheapPlan() {
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش ۵ هزار دلاری", accountSize: 5_000, priceCents: 4_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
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
    tomanPerUsd: 85_000,
    tetraminatorEnabled: true,
    tetraShopId: "257",
    tetraApiKey: KEY,
    ...over,
  });

describe("Tetraminator settings", async () => {
  const { admin } = await people();

  it("needs a shop id, an API key, a rate and an https address to switch on, and keeps the key encrypted", async () => {
    await db.delete(siteSettings).where(eq(siteSettings.key, "payments"));
    await expect(settings(admin.id, { tetraShopId: "" })).rejects.toThrow(/شناسه فروشگاه/);
    await expect(settings(admin.id, { tetraApiKey: "" })).rejects.toThrow(/کلید API/);
    await expect(settings(admin.id, { tomanPerUsd: 0 })).rejects.toThrow(/نرخ دلار/);
    await expect(settings(admin.id, { tetraBaseUrl: "http://api.tetraminator.com/v1" })).rejects.toThrow(/https/);
    await expect(settings(admin.id, { tetraMinToman: 100, tetraMaxToman: 100 })).rejects.toThrow(/حداقل/);
    await settings(admin.id);
    const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, "payments"));
    expect(row.value).not.toContain(KEY);
    const s = await getSiteSettings(db);
    expect(tetraminatorCredentials(s)).toMatchObject({ shopId: "257", apiKey: KEY, baseUrl: BASE, minToman: 50_000, maxToman: 10_000_000, tomanPerUsd: 85_000 });
    expect(paymentOptions(s).map((o) => [o.id, o.label])).toEqual([["tetraminator", "درگاه پرداخت ریالی"]]);
    const both = { ...s, payments: { ...s.payments, paystar: { ...s.payments.paystar, enabled: true, gatewayId: "g", signKeyEnc: s.payments.tetraminator.apiKeyEnc } } };
    expect(paymentOptions(both).map((o) => o.label)).toEqual(["درگاه پرداخت ریالی ۱", "درگاه پرداخت ریالی ۲"]);
    await settings(admin.id, { tetraApiKey: "" });
    expect(tetraminatorCredentials(await getSiteSettings(db))?.apiKey).toBe(KEY);
  });

  it("reads a rate saved with PayStar before the rate was shared", async () => {
    const legacy = { demo: true, paystar: { enabled: false, gatewayId: "", signKeyEnc: null, tomanPerUsd: 91_000 } };
    await db.update(siteSettings).set({ value: JSON.stringify(legacy) }).where(eq(siteSettings.key, "payments"));
    const s = await getSiteSettings(db);
    expect(s.payments.tomanPerUsd).toBe(91_000);
    expect(s.payments.tetraminator.enabled).toBe(false);
    await settings(admin.id);
  });

  it("knows a local address from a public one", () => {
    for (const a of ["http://localhost:3000", "http://127.0.0.1:3000", "http://192.168.1.10", "http://10.0.0.2", "http://172.20.0.1", "http://myhost", "ftp://x.com"]) expect(isLocalAddress(a)).toBe(true);
    for (const a of ["https://greencapital.example", "https://abc.trycloudflare.com", "https://webhook.site/x", "http://172.40.1.1"]) expect(isLocalAddress(a)).toBe(false);
  });

  it("tests the connection without opening an invoice", async () => {
    const fake = fakeTetraminator();
    expect(await tetraminatorTest({ apiKey: KEY, fetchImpl: fake.fetchImpl })).toMatchObject({ ok: true });
    expect(await tetraminatorTest({ apiKey: "wrong", fetchImpl: fake.fetchImpl })).toMatchObject({ ok: false });
    expect(fake.invoices.size).toBe(0);
  });
});

describe("paying with Tetraminator", async () => {
  const { admin } = await people();
  let trader = (await people()).trader;
  beforeEach(async () => {
    trader = (await people()).trader;
  });
  const plan = await cheapPlan();
  await settings(admin.id);

  it("opens an invoice in Toman with a signed callback and sends the payer straight to the gateway", async () => {
    const fake = fakeTetraminator();
    const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, { tetraminator: { fetchImpl: fake.fetchImpl } });
    expect(r.kind).toBe("redirect");
    if (r.kind !== "redirect") throw new Error();
    expect(r.url).toBe("https://pay.tetraminator.com/invoice/pay1/bank");
    const call = fake.calls[0];
    expect(call).toMatchObject({ method: "POST", path: "invoice/create", key: KEY });
    expect(call.body?.price).toBe(tomanFor(4_900, 85_000));
    expect(call.body?.price).toBe(4_165_000);
    expect(call.body?.callback_url).toBe(tetraminatorCallbackUrl(ORIGIN, r.order.id));
    const [order] = await db.select().from(orders).where(eq(orders.id, r.order.id));
    expect(order).toMatchObject({ status: "pending", paymentMethod: "tetraminator", gatewayRef: "pay1", gatewayAmountRial: 41_650_000, gatewayUrl: "https://pay.tetraminator.com/invoice/pay1/bank" });

    const sig = new URL(call.body!.callback_url as string).searchParams.get("sig")!;
    expect(tetraminatorCallbackValid(r.order.id, sig)).toBe(true);
    expect(tetraminatorCallbackValid("another-order", sig)).toBe(false);
    expect(tetraminatorCallbackValid(r.order.id, sig.slice(0, -2) + "xx")).toBe(false);
  });

  it("says plainly that a local site address will not do, and uses the admin's public webhook address instead", async () => {
    const fake = fakeTetraminator();
    const opts = { tetraminator: { fetchImpl: fake.fetchImpl } };
    await expect(
      startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: "http://localhost:3000" }, opts),
    ).rejects.toThrow(/لوکال/);
    expect(fake.calls).toHaveLength(0);
    await expect(settings(admin.id, { tetraCallbackBase: "http://192.168.1.5:3000" })).rejects.toThrow(/عمومی/);
    await settings(admin.id, { tetraCallbackBase: "https://webhook.site/0b7c5a2e-test/" });
    const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: "http://localhost:3000" }, opts);
    expect(r.kind).toBe("redirect");
    const callback = new URL(fake.calls[0].body!.callback_url as string);
    expect(callback.origin + callback.pathname).toBe("https://webhook.site/0b7c5a2e-test/api/payments/tetraminator");
    expect(tetraminatorCallbackValid(r.order.id, callback.searchParams.get("sig")!)).toBe(true);
    await settings(admin.id, { tetraCallbackBase: "" });
  });

  it("builds the payment page from the admin's address and the invoice's pay_id only", async () => {
    const buy = (fetchImpl: ReturnType<typeof fakeTetraminator>["fetchImpl"]) =>
      startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, { tetraminator: { fetchImpl } });
    await expect(settings(admin.id, { tetraPayPage: "https://pay.example.com/invoice/bank" })).rejects.toThrow(/\{pay_id\}/);
    await expect(settings(admin.id, { tetraPayPage: "http://pay.example.com/{pay_id}" })).rejects.toThrow(/https/);
    await settings(admin.id, { tetraPayPage: "https://pay2.tetraminator.com/i/{pay_id}/bank" });
    const custom = await buy(fakeTetraminator().fetchImpl);
    if (custom.kind !== "redirect") throw new Error();
    expect(custom.url).toBe("https://pay2.tetraminator.com/i/pay1/bank");
    await settings(admin.id, { tetraPayPage: "" });

    const fake = fakeTetraminator();
    const odd = async (url: string, init: RequestInit) => {
      const res = await fake.fetchImpl(url, init);
      if (!url.endsWith("invoice/create")) return res;
      const json = (await res.json()) as Record<string, unknown>;
      return Response.json({ ...json, pay_id: "../../evil?x=1" }, { status: 201 });
    };
    await expect(buy(odd)).rejects.toThrow(/pay_id/);
  });

  it("sends the payer to Tetraminator's own choice page when the admin prefers it", async () => {
    await settings(admin.id, { tetraLinkKind: "choice" });
    const fake = fakeTetraminator();
    const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, { tetraminator: { fetchImpl: fake.fetchImpl } });
    if (r.kind !== "redirect") throw new Error();
    expect(r.url).toBe("https://t.me/tetraminator_bot/pay?startapp=choice-pay1");
    await settings(admin.id, { tetraLinkKind: "gateway" });
  });

  it("pays an order only when the inquiry says paid for the right amount, once", async () => {
    const fake = fakeTetraminator();
    const opts = { tetraminator: { fetchImpl: fake.fetchImpl } };
    const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, opts);
    expect(await finishTetraminatorPayment(db, r.order.id, opts)).toMatchObject({ paid: false, state: "pending" });
    expect((await db.select().from(orders).where(eq(orders.id, r.order.id)))[0].status).toBe("pending");

    fake.pay("pay1");
    expect(await finishTetraminatorPayment(db, r.order.id, opts)).toEqual({ paid: true, orderId: r.order.id });
    expect(await finishTetraminatorPayment(db, r.order.id, opts)).toEqual({ paid: true, orderId: r.order.id });
    const [order] = await db.select().from(orders).where(eq(orders.id, r.order.id));
    expect(order).toMatchObject({ status: "paid", paymentRef: "pay1" });
    const accounts = await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, r.order.id));
    expect(accounts).toHaveLength(1);
    expect(accounts[0].phase).toBe("phase1");
    expect(await paidOrderPath(db, r.order.id)).toBe(`/dashboard?purchased=${r.order.id}`);
  });

  it("refuses a paid invoice for another amount, an unknown invoice, and says when the hour to pay is over", async () => {
    const fake = fakeTetraminator();
    const opts = { tetraminator: { fetchImpl: fake.fetchImpl } };
    const a = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, opts);
    fake.invoices.get("pay1")!.paid = true;
    fake.invoices.get("pay1")!.reportAmount = 1_000;
    expect(await finishTetraminatorPayment(db, a.order.id, opts)).toMatchObject({ paid: false, state: "error" });
    expect((await db.select().from(orders).where(eq(orders.id, a.order.id)))[0].status).toBe("pending");

    const b = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, opts);
    fake.invoices.delete("pay2");
    expect(await finishTetraminatorPayment(db, b.order.id, opts)).toMatchObject({ paid: false, state: "error", message: expect.stringContaining("پیدا نشد") });

    const c = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, opts);
    const later = new Date(Date.now() + 61 * 60_000);
    expect(await finishTetraminatorPayment(db, c.order.id, { ...opts, now: later })).toMatchObject({ paid: false, state: "expired" });
  });

  it("refuses an amount outside the shop's range before calling Tetraminator", async () => {
    const fake = fakeTetraminator();
    const [big] = await db
      .insert(plans)
      .values({ name: "چالش ۱۰۰ هزار دلاری", accountSize: 100_000, priceCents: 49_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
      .returning();
    await expect(
      startPurchase(db, { userId: trader.id, planId: big.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, { tetraminator: { fetchImpl: fake.fetchImpl } }),
    ).rejects.toThrow("سقف خرید ریالی تا ۱۰ میلیون تومان می‌باشد.");
    expect(fake.calls).toHaveLength(0);
    const [last] = await db.select().from(orders).where(eq(orders.planId, big.id));
    expect(last.status).toBe("failed");
  });
});

describe("a tournament entry paid with Tetraminator", async () => {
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
      name: "Trade Jackpot تست",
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

  it("joins once the invoice is paid, blocks a second try meanwhile, and counts a late payment as the entry", async () => {
    const fake = fakeTetraminator();
    const opts = { tetraminator: { fetchImpl: fake.fetchImpl } };
    const join = (now = new Date()) => joinTournament(db, { userId: trader.id, tournamentId: id, acceptRules: true, paymentMethod: "tetraminator", origin: ORIGIN }, opts, now);
    const first = await join();
    expect(first.kind).toBe("redirect");
    expect(fake.calls[0].body?.price).toBe(2_125_000);
    await expect(join()).rejects.toThrow(/در جریان/);

    const second = await join(new Date(Date.now() + 66 * 60_000));
    expect(second.kind).toBe("redirect");
    expect((await db.select().from(orders).where(eq(orders.id, first.order.id)))[0].status).toBe("failed");

    fake.pay("pay2");
    expect(await finishTetraminatorPayment(db, second.order.id, opts)).toMatchObject({ paid: true });
    const [entry] = await db.select().from(tournamentEntries).where(eq(tournamentEntries.orderId, second.order.id));
    expect(entry.status).toBe("active");
    expect(await paidOrderPath(db, second.order.id)).toBe(`/dashboard/tournaments/${id}?joined=1`);
    await expect(join(new Date(Date.now() + 200 * 60_000))).rejects.toThrow(/قبلاً/);

    fake.pay("pay1");
    expect(await finishTetraminatorPayment(db, first.order.id, opts)).toMatchObject({ paid: false, state: "error" });
    expect((await db.select().from(orders).where(eq(orders.id, first.order.id)))[0].status).toBe("failed");
    const [note] = await db.select().from(activity).where(eq(activity.entityId, first.order.id));
    expect(note).toMatchObject({ action: "order.paid_after_cancel" });
    expect(note.summary).toContain("بازپرداخت");
  });
});

describe("cancelling a Tetraminator payment", async () => {
  const { admin, trader } = await people();
  const plan = await cheapPlan();
  await settings(admin.id);
  const buy = async (fake: ReturnType<typeof fakeTetraminator>) => {
    const r = await startPurchase(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "tetraminator", origin: ORIGIN }, { tetraminator: { fetchImpl: fake.fetchImpl } });
    if (r.kind !== "redirect") throw new Error();
    return r.order;
  };
  const statusOf = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0].status;

  it("cancels the order when the payer gives up on the site, and its link is not offered again", async () => {
    const fake = fakeTetraminator();
    const opts = { tetraminator: { fetchImpl: fake.fetchImpl } };
    const order = await buy(fake);
    await expect(cancelTetraminatorPayment(db, { orderId: order.id, userId: admin.id }, opts)).rejects.toThrow(/پیدا نشد/);
    expect(await cancelTetraminatorPayment(db, { orderId: order.id, userId: trader.id }, opts)).toMatchObject({ paid: false, state: "failed" });
    expect(await statusOf(order.id)).toBe("failed");
    expect(await finishTetraminatorPayment(db, order.id, opts)).toMatchObject({ paid: false, state: "failed", message: expect.stringContaining("لغو") });
  });

  it("confirms instead when the invoice was already paid", async () => {
    const fake = fakeTetraminator();
    const order = await buy(fake);
    fake.pay("pay1");
    expect(await cancelTetraminatorPayment(db, { orderId: order.id, userId: trader.id }, { tetraminator: { fetchImpl: fake.fetchImpl } })).toEqual({ paid: true, orderId: order.id });
    expect(await statusOf(order.id)).toBe("paid");
  });

  it("cancels the order when the payer cancelled on the gateway", async () => {
    const fake = fakeTetraminator();
    const order = await buy(fake);
    fake.cancel("pay1");
    expect(await finishTetraminatorPayment(db, order.id, { tetraminator: { fetchImpl: fake.fetchImpl } })).toMatchObject({ paid: false, state: "failed" });
    expect(await statusOf(order.id)).toBe("failed");
  });

  it("does not lose a payment made after cancelling: the purchase goes through", async () => {
    const fake = fakeTetraminator();
    const opts = { tetraminator: { fetchImpl: fake.fetchImpl } };
    const order = await buy(fake);
    await cancelTetraminatorPayment(db, { orderId: order.id, userId: trader.id }, opts);
    fake.pay("pay1");
    expect(await finishTetraminatorPayment(db, order.id, opts)).toEqual({ paid: true, orderId: order.id });
    expect(await statusOf(order.id)).toBe("paid");
    const [account] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, order.id));
    expect(account).toMatchObject({ phase: "phase1" });
    const other = await buy(fake);
    await cancelTetraminatorPayment(db, { orderId: other.id, userId: trader.id }, opts);
    fake.invoices.get("pay2")!.reportAmount = 1;
    fake.pay("pay2");
    expect(await finishTetraminatorPayment(db, other.id, opts)).toMatchObject({ paid: false, state: "failed" });
    expect(await statusOf(other.id)).toBe("failed");
  });
});
