import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { plans, positions, siteSettings, tickets, tradingAccounts, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import {
  assignCredentials,
  nextAccountLogin,
  getAccount,
  markFailed,
  markPassed,
  revealPassword,
} from "@/server/services/accounts";
import {
  approveTicket,
  createTicket,
  rejectTicket,
  ticketAccountOptions,
} from "@/server/services/tickets";
import { DomainError } from "@/lib/errors";

async function makeUser(email: string, role: "user" | "admin" = "user") {
  const [u] = await db
    .insert(users)
    .values({ name: email.split("@")[0], email, passwordHash: "x", role })
    .returning();
  return u;
}

async function makePlan() {
  const [p] = await db
    .insert(plans)
    .values({
      name: "چالش ۱۰۰ هزار دلاری",
      accountSize: 100_000,
      priceCents: 49_900,
      phase1Target: 8,
      phase2Target: 5,
      maxDailyLoss: 5,
      maxTotalLoss: 10,
      minTradingDays: 4,
      leverage: "1:100",
      profitSplit: 80,
    })
    .returning();
  return p;
}

const idCard = () => new File([Buffer.from("fake-image")], "id-card.png", { type: "image/png" });

const closedTrade = (accountId: string, daysAgo: number, profitCents = 100_00) => ({
  accountId,
  symbol: "EURUSD",
  side: "buy" as const,
  volume: 1,
  openPrice: 1.1,
  openTime: new Date(Date.now() - daysAgo * 86_400_000),
  status: "closed" as const,
  closePrice: 1.101,
  closeTime: new Date(Date.now() - daysAgo * 86_400_000 + 3_600_000),
  closeReason: "manual" as const,
  profitCents,
});

async function reachTarget(accountId: string, targetPct: number, days = 4) {
  for (let d = 1; d <= days; d++) await db.insert(positions).values(closedTrade(accountId, d));
  const [a] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId));
  await db.update(tradingAccounts).set({ balanceCents: Math.round(a.startingBalance * 100 * (1 + targetPct / 100)) }).where(eq(tradingAccounts.id, accountId));
}

describe("challenge purchase and account chain", async () => {
  const admin = await makeUser("admin@test.ir", "admin");
  const trader = await makeUser("trader@test.ir");
  const plan = await makePlan();

  it("refuses a purchase when the terms checkbox is not ticked", async () => {
    await expect(
      purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: false, paymentMethod: "usdt_trc20" }),
    ).rejects.toThrow(DomainError);
  });

  it("opens a Phase 1 account awaiting credentials and stores the accepted rules", async () => {
    const { order, account } = await purchaseChallenge(db, {
      userId: trader.id,
      planId: plan.id,
      acceptTerms: true,
      paymentMethod: "usdt_trc20",
    });
    expect(order.status).toBe("paid");
    expect(JSON.parse(order.rulesSnapshot).phase1Target).toBe(8);
    expect(account.phase).toBe("phase1");
    expect(account.status).toBe("awaiting_credentials");
    expect(account.parentId).toBeNull();
  });

  it("shows only the passed challenge's account in the chain when one challenge fails and the other passes", async () => {
    const a = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
    const b = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
    await assignCredentials(db, { accountId: a.account.id, adminId: admin.id, login: "51000001", password: "Pa55word", server: "GreenCapital-Demo" });
    await assignCredentials(db, { accountId: b.account.id, adminId: admin.id, login: "51000002", password: "Pa55word", server: "GreenCapital-Demo" });

    const stored = await getAccount(db, a.account.id);
    expect(stored!.passwordEnc).not.toContain("Pa55word");
    expect(revealPassword(stored!)).toBe("Pa55word");

    await markFailed(db, { accountId: a.account.id, adminId: admin.id, reason: "عبور از حد ضرر روزانه" });

    let options = await ticketAccountOptions(db, trader.id);
    expect(options.phase1_passed.find((o) => o.id === b.account.id)?.blockedReason).toBe("هنوز به هدف نرسیده: سود ۰٪ از ۸٪، ۰ از ۴ روز معاملاتی");
    await expect(createTicket(db, { userId: trader.id, type: "phase1_passed", accountId: b.account.id, body: "زود" })).rejects.toThrow("هنوز به هدف نرسیده");
    await reachTarget(b.account.id, 8);
    options = await ticketAccountOptions(db, trader.id);
    const logins = options.phase1_passed.map((o) => o.login);
    expect(logins).toContain("51000002");
    expect(logins).not.toContain("51000001");
    expect(options.phase1_passed.find((o) => o.id === b.account.id)).toMatchObject({ blockedReason: undefined, passInfo: "سود ۸٪ (هدف ۸٪) و ۴ روز معاملاتی (حداقل ۴)" });

    await expect(
      createTicket(db, { userId: trader.id, type: "phase1_passed", accountId: a.account.id, body: "پاس شدم" }),
    ).rejects.toThrow("قابل انتخاب نیست");

    const ticket = await createTicket(db, { userId: trader.id, type: "phase1_passed", accountId: b.account.id, body: "هدف ۸٪ رسید" });

    const again = await ticketAccountOptions(db, trader.id);
    expect(again.phase1_passed.find((o) => o.id === b.account.id)?.blockedReason).toBeTruthy();
    await expect(
      createTicket(db, { userId: trader.id, type: "phase1_passed", accountId: b.account.id, body: "دوباره" }),
    ).rejects.toThrow(DomainError);

    await approveTicket(db, {
      ticketId: ticket.id,
      adminId: admin.id,
      credentials: { login: "52000002", password: "Phase2pw", server: "GreenCapital-Demo" },
    });

    const [phase2] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, b.account.id));
    expect(phase2.phase).toBe("phase2");
    expect(phase2.status).toBe("active");
    expect(phase2.login).toBe("52000002");
    expect((await getAccount(db, b.account.id))!.status).toBe("passed");

    const childrenOfFailed = await db.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, a.account.id));
    expect(childrenOfFailed).toHaveLength(0);
    await expect(markPassed(db, { accountId: a.account.id, adminId: admin.id })).rejects.toThrow(DomainError);
  });

  it("refuses credentials for a next-phase account whose parent is not passed", async () => {
    const c = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
    await assignCredentials(db, { accountId: c.account.id, adminId: admin.id, login: "51000003", password: "Pa55word", server: "S" + "1" });
    await markFailed(db, { accountId: c.account.id, adminId: admin.id, reason: "حد ضرر کلی" });
    const [forged] = await db
      .insert(tradingAccounts)
      .values({
        userId: trader.id,
        orderId: c.order.id,
        planId: plan.id,
        parentId: c.account.id,
        phase: "phase2",
        platform: "MetaTrader 5",
        startingBalance: 100_000,
      })
      .returning();
    await expect(
      assignCredentials(db, { accountId: forged.id, adminId: admin.id, login: "52000003", password: "Pa55word", server: "S1" }),
    ).rejects.toThrow("پاس نشده");
  });

  it("gives the next account number in sequence and a random password when the admin types none", async () => {
    const d = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
    const expected = await nextAccountLogin(db);
    const given = await assignCredentials(db, { accountId: d.account.id, adminId: admin.id });
    expect(given.login).toBe(expected);
    expect(given.password).toMatch(/^[A-Za-z0-9]{10}$/);
    expect(await nextAccountLogin(db)).toBe(String(Number(expected) + 1));

    await reachTarget(d.account.id, 8.5);
    const ticket = await createTicket(db, { userId: trader.id, type: "phase1_passed", accountId: d.account.id, body: "پاس شد" });
    await approveTicket(db, { ticketId: ticket.id, adminId: admin.id, credentials: {} });
    const [p2] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, d.account.id));
    expect(p2).toMatchObject({ status: "active", login: String(Number(expected) + 1) });
  });
});

describe("Phase 2, identity verification, funded account and withdrawals", async () => {
  const admin = await makeUser("admin2@test.ir", "admin");
  const trader = await makeUser("trader2@test.ir");
  const plan = await makePlan();

  it("runs the whole chain from Phase 2 to a payout", async () => {
    const { account: p1 } = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "rial_gateway" });
    await assignCredentials(db, { accountId: p1.id, adminId: admin.id, login: "61000001", password: "pw-1234", server: "Live" });
    const p2 = await markPassed(db, { accountId: p1.id, adminId: admin.id });
    expect(p2.parentId).toBe(p1.id);
    await assignCredentials(db, { accountId: p2.id, adminId: admin.id, login: "62000001", password: "pw-1234", server: "Live" });

    await reachTarget(p2.id, 5);
    const options = await ticketAccountOptions(db, trader.id);
    expect(options.phase2_passed.map((o) => o.id)).toEqual([p2.id]);
    expect(options.phase1_passed).toHaveLength(0);
    expect(options.withdrawal).toHaveLength(0);

    const pass2 = await createTicket(db, { userId: trader.id, type: "phase2_passed", accountId: p2.id, body: "هدف ۵٪ رسید" });

    await expect(
      approveTicket(db, { ticketId: pass2.id, adminId: admin.id, credentials: { login: "70000001", password: "real-pw", server: "Live" } }),
    ).rejects.toThrow("احراز هویت");
    expect((await getAccount(db, p2.id))!.status).toBe("active");

    await approveTicket(db, { ticketId: pass2.id, adminId: admin.id });
    const [funded] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, p2.id));
    expect(funded.phase).toBe("funded");
    expect(funded.status).toBe("awaiting_credentials");

    const kycOptions = (await ticketAccountOptions(db, trader.id)).kyc;
    expect(kycOptions.map((o) => o.id)).toContain(p2.id);
    await expect(createTicket(db, { userId: trader.id, type: "kyc", accountId: p2.id, body: "مدارک" })).rejects.toThrow("پیوست");
    const kyc = await createTicket(db, { userId: trader.id, type: "kyc", accountId: p2.id, body: "مدارک", files: [idCard()] });
    const [pendingUser] = await db.select().from(users).where(eq(users.id, trader.id));
    expect(pendingUser.kycStatus).toBe("pending");
    await approveTicket(db, { ticketId: kyc.id, adminId: admin.id });

    await assignCredentials(db, { accountId: funded.id, adminId: admin.id, login: "70000001", password: "real-pw", server: "Live" });

    await db.update(tradingAccounts).set({ balanceCents: 104_000_00 }).where(eq(tradingAccounts.id, funded.id));
    let w = await ticketAccountOptions(db, trader.id);
    expect(w.withdrawal.map((o) => o.id)).toEqual([funded.id]);
    expect(w.withdrawal[0].blockedReason).toContain("۲۱ روز");
    const trade = (daysAgo: number) => ({
      accountId: funded.id,
      symbol: "EURUSD",
      side: "buy" as const,
      volume: 1,
      openPrice: 1.1,
      openTime: new Date(Date.now() - daysAgo * 86_400_000),
      status: "closed" as const,
      closePrice: 1.104,
      closeTime: new Date(Date.now() - daysAgo * 86_400_000 + 3_600_000),
      closeReason: "manual" as const,
      profitCents: 4_000_00,
    });
    const [first] = await db.insert(positions).values(trade(10)).returning();
    w = await ticketAccountOptions(db, trader.id);
    expect(w.withdrawal[0].blockedReason).toContain("۲۱ روز پس از اولین معامله");
    await expect(
      createTicket(db, { userId: trader.id, type: "withdrawal", accountId: funded.id, body: "", confirmedAmountCents: 3_200_00, confirmProfit: true, payoutMethod: "usdt_trc20", payoutAddress: "T" + "1".repeat(33) }),
    ).rejects.toThrow("اولین برداشت");
    await db.update(positions).set({ openTime: new Date(Date.now() - 22 * 86_400_000) }).where(eq(positions.id, first.id));
    w = await ticketAccountOptions(db, trader.id);
    expect(w.withdrawal[0].blockedReason).toBeUndefined();
    const withdraw = (over: { confirmedAmountCents?: number; confirmProfit?: boolean; payoutMethod?: string; payoutAddress?: string } = {}) =>
      createTicket(db, {
        userId: trader.id,
        type: "withdrawal",
        accountId: funded.id,
        body: "",
        confirmedAmountCents: 3_200_00,
        confirmProfit: true,
        payoutMethod: "usdt_trc20",
        payoutAddress: "T" + "1".repeat(33),
        ...over,
      });
    await expect(withdraw({ confirmProfit: false })).rejects.toThrow("بررسی و تأیید");
    await expect(withdraw({ confirmedAmountCents: 4_000_00 })).rejects.toThrow("۳٬۲۰۰");
    const ask = (payoutMethod: string, payoutAddress: string) => withdraw({ payoutMethod, payoutAddress });
    await expect(ask("bank_iban", "IR820540102680020817909002")).rejects.toThrow("شبکه کیف پول تتر را انتخاب کنید");
    await expect(ask("usdt_trc20", "IR820540102680020817909002")).rejects.toThrow("آدرس کیف پول TRC20 درست نیست");
    await expect(ask("usdt_bep20", "T" + "1".repeat(33))).rejects.toThrow("آدرس کیف پول BEP20 درست نیست");
    const payout = await withdraw();
    expect(payout).toMatchObject({ amountCents: 3_200_00, requestedAmountCents: 3_200_00 });
    await approveTicket(db, { ticketId: payout.id, adminId: admin.id, note: "TXID: abc" });
    expect((await getAccount(db, funded.id))!.status).toBe("closed");
    const [next] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, funded.id));
    expect(next).toMatchObject({ phase: "funded", status: "active", startingBalance: 100_000, balanceCents: 100_000_00 });
    expect(Number(next.login)).toBeGreaterThan(70_000_001);
    expect(revealPassword(next)).toMatch(/^[A-Za-z0-9]{10}$/);

    await db
      .insert(siteSettings)
      .values({ key: "delivery", value: JSON.stringify({ autoPhase1: false, afterPayout: "reset" }) })
      .onConflictDoUpdate({ target: siteSettings.key, set: { value: JSON.stringify({ autoPhase1: false, afterPayout: "reset" }) } });
    await db.update(tradingAccounts).set({ balanceCents: 101_000_00 }).where(eq(tradingAccounts.id, next.id));
    const DAY = 86_400_000;
    const nextReason = async (now = new Date()) => (await ticketAccountOptions(db, trader.id, now)).withdrawal.find((o) => o.id === next.id)?.blockedReason;
    expect(await nextReason()).toContain("پس از اولین برداشت، هر ۱۴ روز یک بار");
    const withdrawNext = (amount: number) =>
      createTicket(db, { userId: trader.id, type: "withdrawal", accountId: next.id, body: "", confirmedAmountCents: amount, confirmProfit: true, payoutMethod: "usdt_trc20", payoutAddress: "T" + "1".repeat(33) });
    await expect(withdrawNext(800_00)).rejects.toThrow("برداشت بعدی از");
    const [firstRequest] = await db.select().from(tickets).where(eq(tickets.id, payout.id));
    expect(await nextReason(new Date(+firstRequest.createdAt + 14 * DAY - 1000))).toContain("برداشت بعدی");
    expect(await nextReason(new Date(+firstRequest.createdAt + 14 * DAY))).toBeUndefined();
    await db.update(tickets).set({ createdAt: new Date(Date.now() - 14 * DAY) }).where(eq(tickets.id, payout.id));
    expect(await nextReason()).toBeUndefined();
    const again = await withdrawNext(800_00);
    await approveTicket(db, { ticketId: again.id, adminId: admin.id });
    expect(await getAccount(db, next.id)).toMatchObject({ status: "active", balanceCents: 100_000_00 });
    await db.update(tradingAccounts).set({ balanceCents: 100_500_00 }).where(eq(tradingAccounts.id, next.id));
    expect(await nextReason()).toContain("برداشت بعدی");
    expect(await nextReason(new Date(+again.createdAt + 14 * DAY))).toBeUndefined();
    await db.insert(siteSettings).values({ key: "delivery", value: JSON.stringify({ autoPhase1: false }) }).onConflictDoUpdate({ target: siteSettings.key, set: { value: JSON.stringify({ autoPhase1: false }) } });
  });

  it("can reject a pass request and fail the account in one step", async () => {
    const { account } = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
    await assignCredentials(db, { accountId: account.id, adminId: admin.id, login: "61000009", password: "pw-1234", server: "Live" });
    await reachTarget(account.id, 8);
    const t = await createTicket(db, { userId: trader.id, type: "phase1_passed", accountId: account.id, body: "پاس" });
    await rejectTicket(db, { ticketId: t.id, adminId: admin.id, reason: "نقض حد ضرر روزانه در روز سوم", failAccount: true });
    expect((await getAccount(db, account.id))!.status).toBe("failed");
    expect((await ticketAccountOptions(db, trader.id)).phase1_passed.map((o) => o.id)).not.toContain(account.id);
  });

  it("waits for the trading days, the target and closed trades before a pass, and for the calendar days and a profit before a payout", async () => {
    const { account } = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
    await assignCredentials(db, { accountId: account.id, adminId: admin.id, login: "61000010", password: "pw-1234", server: "Live" });
    const reason = async () => (await ticketAccountOptions(db, trader.id)).phase1_passed.find((o) => o.id === account.id)?.blockedReason;
    await reachTarget(account.id, 9, 2);
    expect(await reason()).toBe("هنوز به هدف نرسیده: ۲ از ۴ روز معاملاتی");
    await reachTarget(account.id, 9, 4);
    const [open] = await db.insert(positions).values({ ...closedTrade(account.id, 0), status: "open", closePrice: null, closeTime: null, closeReason: null, profitCents: null }).returning();
    expect(await reason()).toContain("پوزیشن‌ها و سفارش‌های باز");
    await db.delete(positions).where(eq(positions.id, open.id));
    expect(await reason()).toBeUndefined();
    await markFailed(db, { accountId: account.id, adminId: admin.id, reason: "حد ضرر روزانه" });
    expect((await ticketAccountOptions(db, trader.id)).phase1_passed.map((o) => o.id)).not.toContain(account.id);
  });
});
