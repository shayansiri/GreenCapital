import { eq, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";

const { db } = await import("../src/server/db");
const { orders, plans, positions, tickets, tradingAccounts, users, ticketMessages } = await import("../src/server/db/schema");
const { PLATFORM } = await import("../src/config/business");
const { INSTRUMENT_MAP } = await import("../src/lib/trading/instruments");
const { hashPassword } = await import("../src/server/auth/password");
const { purchaseChallenge } = await import("../src/server/services/orders");
const { assignCredentials, markFailed, markPassed } = await import("../src/server/services/accounts");
const { approveTicket, createTicket, addMessage, ticketAccountOptions } = await import("../src/server/services/tickets");
const { withdrawalShare } = await import("../src/lib/payouts");

const DAY = 24 * 60 * 60 * 1000;

async function ensureUser(name: string, email: string, password: string, role: "user" | "admin" = "user", phone?: string) {
  const [existing] = await db.select().from(users).where(eq(users.email, email));
  if (existing) return existing;
  const [created] = await db
    .insert(users)
    .values({ name, email, phone, role, passwordHash: await hashPassword(password) })
    .returning();
  return created;
}

const demo = process.argv.includes("--demo");
if (demo && process.env.NODE_ENV === "production") throw new Error("Demo accounts are only for local development");
if (!demo && (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD)) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD before seeding");
const adminEmail = process.env.ADMIN_EMAIL || "admin@example.test";
const adminPassword = process.env.ADMIN_PASSWORD || randomBytes(18).toString("base64url");
const [priorAdmin] = await db.select({ id: users.id }).from(users).where(eq(users.email, adminEmail));
const admin = await ensureUser("مدیر گرین کپیتال", adminEmail, adminPassword, "admin");
if (!priorAdmin && !process.env.ADMIN_PASSWORD) console.log("Local admin password:", adminPassword);
console.log(`✓ Admin: ${adminEmail}`);

const base = { phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", platform: PLATFORM.name };
const planSeed = [
  { name: "چالش ۱ هزار دلاری", accountSize: 1_000, priceCents: 1_500, profitSplit: 80, sortOrder: 1 },
  { name: "چالش ۲ هزار دلاری", accountSize: 2_000, priceCents: 2_500, profitSplit: 80, sortOrder: 2 },
  { name: "چالش ۳ هزار دلاری", accountSize: 3_000, priceCents: 3_500, profitSplit: 80, sortOrder: 3 },
  { name: "چالش ۵ هزار دلاری", accountSize: 5_000, priceCents: 4_900, profitSplit: 80, sortOrder: 4, isPopular: true },
  { name: "چالش ۷ هزار دلاری", accountSize: 7_000, priceCents: 6_500, profitSplit: 80, sortOrder: 5 },
  { name: "چالش ۱۰ هزار دلاری", accountSize: 10_000, priceCents: 8_900, profitSplit: 80, sortOrder: 6 },
  { name: "چالش ۲۵ هزار دلاری", accountSize: 25_000, priceCents: 18_900, profitSplit: 80, sortOrder: 7 },
];
const [{ n: planCount }] = await db.select({ n: sql<number>`count(*)` }).from(plans).where(eq(plans.kind, "challenge"));
if (planCount === 0) {
  await db.insert(plans).values(planSeed.map((p) => ({ ...base, ...p })));
  console.log(`✓ ${planSeed.length} challenge plans`);
}

if (process.argv.includes("--demo")) {
  const [already] = await db.select().from(users).where(eq(users.email, "sara@example.com"));
  if (already) {
    console.log("• Demo data already present");
    process.exit(0);
  }
  const allPlans = await db.select().from(plans).where(eq(plans.kind, "challenge"));
  const plan = (size: number) => allPlans.find((p) => p.accountSize === size)!;
  let loginSeq = 51_204_000;
  const nextLogin = async () => {
    const [{ top }] = await db.select({ top: sql<number | null>`max(cast(${tradingAccounts.login} as integer))` }).from(tradingAccounts);
    loginSeq = Math.max(loginSeq, Number(top ?? 0)) + 1;
    return String(loginSeq);
  };

  const backdate = async (orderId: string, daysAgo: number) => {
    const at = new Date(Date.now() - daysAgo * DAY - Math.floor(Math.random() * 8) * 60 * 60 * 1000);
    await db.update(orders).set({ createdAt: at, paidAt: at, termsAcceptedAt: at }).where(eq(orders.id, orderId));
    await db.update(tradingAccounts).set({ createdAt: at }).where(eq(tradingAccounts.orderId, orderId));
  };
  const buy = async (userId: string, size: number, daysAgo: number) => {
    const r = await purchaseChallenge(db, { userId, planId: plan(size).id, acceptTerms: true, paymentMethod: "usdt_trc20" }, { deliver: "manual" });
    await backdate(r.order.id, daysAgo);
    return r;
  };
  const give = async (accountId: string) =>
    assignCredentials(db, { accountId, adminId: admin.id, login: await nextLogin(), password: "Sb" + Math.random().toString(36).slice(2, 9) });
  const pass = (accountId: string) => db.transaction((tx) => markPassed(tx, { accountId, adminId: admin.id }));
  const trades = async (accountId: string, delta: number, days: number, endDaysAgo = 0) => {
    const [acc] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId));
    const n = days * 2;
    const weights = Array.from({ length: n }, (_, i) => 1 + Math.sin(i * 2.3) * 0.9);
    const sum = weights.reduce((a, b) => a + b, 0);
    const nets = weights.map((w) => Math.round((delta * 100 * w) / sum));
    nets[n - 1] += delta * 100 - nets.reduce((a, b) => a + b, 0);
    if (n > 3 && delta > 0) {
      const win = nets[1];
      const loss = Math.round(Math.abs(win) * 0.6);
      nets[1] = -loss;
      nets[2] += win + loss;
    }
    const specs = [
      { symbol: "EURUSD", price: 1.0852, volume: 1 },
      { symbol: "XAUUSD", price: 2650.4, volume: 0.5 },
      { symbol: "GBPUSD", price: 1.2701, volume: 1 },
      { symbol: "NAS100", price: 20010.5, volume: 2 },
    ];
    const rows = nets.map((net, i) => {
      const spec = specs[i % specs.length];
      const inst = INSTRUMENT_MAP[spec.symbol];
      const commissionCents = Math.round(inst.commissionPerLot * spec.volume * 100);
      const profitCents = net + commissionCents;
      const side = i % 3 === 0 ? ("sell" as const) : ("buy" as const);
      const move = profitCents / 100 / (spec.volume * inst.contractSize) * (side === "buy" ? 1 : -1);
      const openTime = Date.now() - (endDaysAgo + days - Math.floor(i / 2)) * DAY + (9 + (i % 2) * 5) * 3_600_000;
      return {
        accountId,
        symbol: spec.symbol,
        side,
        volume: spec.volume,
        openPrice: spec.price,
        openTime: new Date(openTime),
        status: "closed" as const,
        closePrice: Number((spec.price + move).toFixed(inst.digits)),
        closeTime: new Date(openTime + (1 + (i % 4)) * 3_600_000),
        closeReason: net > 0 && i % 4 === 0 ? ("tp" as const) : net < 0 ? ("sl" as const) : ("manual" as const),
        profitCents,
        commissionCents,
      };
    });
    await db.insert(positions).values(rows);
    const balanceCents = (acc.balanceCents ?? acc.startingBalance * 100) + delta * 100;
    await db.update(tradingAccounts).set({ balanceCents, equityCents: balanceCents, equityUpdatedAt: new Date() }).where(eq(tradingAccounts.id, accountId));
  };

  const demoPassword = randomBytes(18).toString("base64url");
  const sara = await ensureUser("سارا محمدی", "sara@example.com", demoPassword);

  const failed = await buy(sara.id, 5_000, 27);
  await give(failed.account.id);
  await trades(failed.account.id, -261, 6, 21);
  await markFailed(db, { accountId: failed.account.id, adminId: admin.id, reason: "عبور از حد ضرر روزانه ۵٪ در روز ششم معاملاتی" });

  const inPhase2 = await buy(sara.id, 7_000, 21);
  await give(inPhase2.account.id);
  await trades(inPhase2.account.id, 589, 6, 8);
  const t1 = await createTicket(db, { userId: sara.id, type: "phase1_passed", accountId: inPhase2.account.id, body: "سلام، هدف ۸٪ فاز ۱ رسید و ۶ روز معاملاتی هم کامل شد." });
  await approveTicket(db, { ticketId: t1.id, adminId: admin.id, credentials: { login: await nextLogin(), password: "Ph2-" + Math.random().toString(36).slice(2, 8) } });
  const [p2] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, inPhase2.account.id));
  await trades(p2.id, 220, 3, 0);

  const fundedChain = await buy(sara.id, 25_000, 60);
  await give(fundedChain.account.id);
  await trades(fundedChain.account.id, 2_080, 5, 50);
  const fp2 = await pass(fundedChain.account.id);
  await give(fp2.id);
  await trades(fp2.id, 1_360, 4, 42);
  const t2 = await createTicket(db, { userId: sara.id, type: "phase2_passed", accountId: fp2.id, body: "فاز ۲ هم با ۵٫۴٪ سود تمام شد. لطفاً حساب واقعی را صادر کنید." });
  await approveTicket(db, { ticketId: t2.id, adminId: admin.id });
  const kycFile = new File([Buffer.from("demo id card")], "kart-melli.png", { type: "image/png" });
  const t3 = await createTicket(db, { userId: sara.id, type: "kyc", accountId: fp2.id, body: "تصویر کارت ملی و سلفی پیوست شد.", files: [kycFile] });
  await approveTicket(db, { ticketId: t3.id, adminId: admin.id });
  const [funded] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, fp2.id));
  await give(funded.id);
  await trades(funded.id, 1_150, 5, 24);
  const fundedOption = (await ticketAccountOptions(db, sara.id)).withdrawal.find((o) => o.id === funded.id)!;
  const t4 = await createTicket(db, {
    userId: sara.id,
    type: "withdrawal",
    accountId: funded.id,
    body: "اولین برداشت سود.",
    confirmedAmountCents: withdrawalShare(fundedOption)!.shareCents,
    confirmProfit: true,
    payoutMethod: "usdt_trc20",
    payoutAddress: "T" + "1".repeat(33),
  });
  await approveTicket(db, { ticketId: t4.id, adminId: admin.id, note: "شناسه تراکنش: 7f3c…a91e" });
  await trades(funded.id, 640, 2, 0);

  const fresh = await buy(sara.id, 10_000, 0);
  void fresh;

  const general = await createTicket(db, { userId: sara.id, type: "general", subject: "سؤال درباره معامله در زمان اخبار", body: "در فاز ۲ می‌توانم هنگام انتشار NFP معامله باز داشته باشم؟" });
  await addMessage(db, { ticketId: general.id, authorId: admin.id, body: "در فازهای ارزیابی محدودیتی برای اخبار نیست. در حساب واقعی از ۲ دقیقه قبل تا ۲ دقیقه بعد از اخبار پراهمیت معامله باز و بسته نکنید.", asAdmin: true });

  const reza = await ensureUser("رضا کریمی", "reza@example.com", demoPassword);
  const rz = await buy(reza.id, 5_000, 9);
  await give(rz.account.id);
  await trades(rz.account.id, 431, 5, 1);
  await createTicket(db, { userId: reza.id, type: "phase1_passed", accountId: rz.account.id, body: "هدف سود فاز ۱ (۸٪) رسید. لطفاً بررسی کنید." });
  await buy(reza.id, 25_000, 1);

  const names = ["نگار احمدی", "امیر حسینی", "مهسا رضایی", "پویا جعفری", "الهام موسوی", "کیان صادقی", "ترانه کاظمی", "بهراد نوری", "شیما فرهادی", "آرش قاسمی"];
  const sizes = [10_000, 25_000, 5_000, 3_000, 7_000, 25_000, 1_000, 2_000, 5_000, 10_000];
  for (let i = 0; i < names.length; i++) {
    const u = await ensureUser(names[i], `trader${i + 1}@example.com`, demoPassword);
    const r = await buy(u.id, sizes[i], 2 + ((i * 3) % 28));
    await give(r.account.id);
    if (i % 4 === 1) await markFailed(db, { accountId: r.account.id, adminId: admin.id, reason: "عبور از حد ضرر کلی" });
    if (i % 2 === 0) {
      const again = await buy(u.id, sizes[(i + 3) % sizes.length], (i * 5) % 26);
      if (i % 4 === 0) await give(again.account.id);
    }
  }

  const allTickets = await db.select().from(tickets);
  for (const t of allTickets) {
    const msgs = await db.select().from(ticketMessages).where(eq(ticketMessages.ticketId, t.id));
    msgs.sort((a, b) => +a.createdAt - +b.createdAt);
    const start = Date.now() - (5 + (t.number % 7)) * DAY;
    for (let i = 0; i < msgs.length; i++) {
      await db.update(ticketMessages).set({ createdAt: new Date(start + i * 5 * 60 * 60 * 1000) }).where(eq(ticketMessages.id, msgs[i].id));
    }
    const created = new Date(start);
    const updated = new Date(start + Math.max(0, msgs.length - 1) * 5 * 60 * 60 * 1000);
    await db.update(tickets).set({ createdAt: created, updatedAt: updated, resolvedAt: t.resolvedAt ? updated : null }).where(eq(tickets.id, t.id));
  }

  console.log("✓ Demo data: sara@example.com / reza@example.com. Local password:", demoPassword);
}

process.exit(0);
