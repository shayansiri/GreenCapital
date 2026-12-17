import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { certificates, plans, positions, ticketMessages, tickets, tradingAccounts, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { assignCredentials, markPassed } from "@/server/services/accounts";
import { approveTicket, createTicket, getTicketDetail } from "@/server/services/tickets";
import {
  certificateNumber,
  certificateText,
  claimCertificate,
  formatIssuedOn,
  formatProfit,
  parseAmount,
  parseHolderName,
  parseIssuedOn,
  saveCertificate,
  suggestedHolderName,
  todayIso,
} from "@/server/services/certificates";
import { renderCertificate } from "@/server/certificates/render";

async function makeUser(email: string, role: "user" | "admin" = "user", name = email.split("@")[0]) {
  const [u] = await db.insert(users).values({ name, email, passwordHash: "x", role }).returning();
  return u;
}

describe("certificate fields", () => {
  it("take an English name and a Gregorian date only", () => {
    expect(parseHolderName("  Ali   Rezaei ")).toBe("Ali Rezaei");
    expect(parseHolderName("Mohammad-Reza O'Brien Jr.")).toBe("Mohammad-Reza O'Brien Jr.");
    expect(() => parseHolderName("علی رضایی")).toThrow("حروف انگلیسی");
    expect(() => parseHolderName("")).toThrow("نام انگلیسی");
    expect(() => parseHolderName("A".repeat(41))).toThrow("۴۰");
    expect(parseIssuedOn("2026-12-02")).toBe("2026-12-02");
    expect(() => parseIssuedOn("2026-02-30")).toThrow("میلادی");
    expect(() => parseIssuedOn("1405-09-11")).toThrow("درست نیست");
    expect(formatIssuedOn("2026-12-02")).toBe("2 December 2026");
    expect(parseAmount("1250")).toBe(1_250_00);
    expect(parseAmount("۱۲۵۰٫۵")).toBe(1_250_50);
    expect(parseAmount("12,480.75")).toBe(12_480_75);
    expect(() => parseAmount("")).toThrow("به دلار");
    expect(() => parseAmount("12a")).toThrow("فقط با عدد");
    expect(() => parseAmount("1.234")).toThrow("فقط با عدد");
    expect(() => parseAmount("0")).toThrow("بیشتر از صفر");
    expect(formatProfit(1_250_00)).toBe("1,250 $");
    expect(formatProfit(12_480_50)).toBe("12,480.50 $");
    expect(certificateNumber("challenge", 128, "2026-11-15")).toBe("GC-CP-2611-0128");
    expect(certificateNumber("payout", 7, "2027-01-03")).toBe("GC-PW-2701-0007");
  });
});

describe("certificates with approved requests", async () => {
  const admin = await makeUser("cert-admin@test.ir", "admin");
  const trader = await makeUser("cert-trader@test.ir", "user", "علی رضایی");
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش ۵۰ هزار", accountSize: 50_000, priceCents: 29_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 })
    .returning();
  const { account: p1 } = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "rial_gateway" });
  await assignCredentials(db, { accountId: p1.id, adminId: admin.id, login: "81000001", password: "pw-1234", server: "Live" });
  const p2 = await markPassed(db, { accountId: p1.id, adminId: admin.id });
  await assignCredentials(db, { accountId: p2.id, adminId: admin.id, login: "82000001", password: "pw-1234", server: "Live" });

  it("lets the trader issue the challenge certificate with their name once phase 2 is approved", async () => {
    expect(await suggestedHolderName(db, trader.id, trader.name)).toBe("");
    await db.insert(positions).values({ accountId: p2.id, symbol: "EURUSD", side: "buy", volume: 1, openPrice: 1.1, openTime: new Date(Date.now() - 86_400_000), status: "closed", closePrice: 1.12, closeTime: new Date(), closeReason: "manual", profitCents: 2_500_00 });
    await db.update(tradingAccounts).set({ balanceCents: 52_500_00 }).where(eq(tradingAccounts.id, p2.id));
    const pass2 = await createTicket(db, { userId: trader.id, type: "phase2_passed", accountId: p2.id, body: "هدف رسید" });
    const claim = (holderName: string, userId = trader.id) => claimCertificate(db, { ticketId: pass2.id, userId, holderName });
    await expect(claim("Ali Rezaei")).rejects.toThrow("بعد از تأیید");

    await approveTicket(db, { ticketId: pass2.id, adminId: admin.id });
    let detail = (await getTicketDetail(db, pass2.id))!;
    expect(detail.status).toBe("approved");
    expect(detail.certificate).toBeNull();
    const msgs = await db.select().from(ticketMessages).where(eq(ticketMessages.ticketId, pass2.id));
    expect(msgs.some((m) => m.kind === "system" && m.body.includes("گواهی پاس شدن چالش شما آماده صدور است"))).toBe(true);

    await expect(claim("علی رضایی")).rejects.toThrow("حروف انگلیسی");
    await expect(claim("Ali Rezaei", admin.id)).rejects.toThrow("پیدا نشد");
    const cert = await claim(" Ali  Rezaei");
    detail = (await getTicketDetail(db, pass2.id))!;
    const issuedOn = todayIso(detail.resolvedAt!);
    expect(detail.certificate).toMatchObject({ kind: "challenge", userId: trader.id, holderName: "Ali Rezaei", issuedOn, accountSize: 50_000, amountCents: null, version: 1, createdBy: trader.id });
    expect(cert.number).toBe(`GC-CP-${issuedOn.slice(2, 4)}${issuedOn.slice(5, 7)}-${String(pass2.number).padStart(4, "0")}`);
    expect(certificateText(cert)).toMatchObject({ name: "Ali Rezaei", accountSize: "$50,000" });
    await expect(claim("Someone Else")).rejects.toThrow("قبلاً صادر شده");

    const fixed = await saveCertificate(db, { ticketId: pass2.id, adminId: admin.id, holderName: "Ali Rezaei Moghaddam", issuedOn: "2026-12-03" });
    expect(fixed).toMatchObject({ id: detail.certificate!.id, holderName: "Ali Rezaei Moghaddam", issuedOn: "2026-12-03", version: 2, number: detail.certificate!.number });
    expect(await suggestedHolderName(db, trader.id, trader.name)).toBe("Ali Rezaei Moghaddam");
  });

  it("pays and prints the profit the admin approved, the trader's confirmed share or another amount", async () => {
    const [funded] = await db
      .update(tradingAccounts)
      .set({ status: "active", login: "83000001", balanceCents: 52_000_00 })
      .where(eq(tradingAccounts.parentId, p2.id))
      .returning();
    const withdraw = (amountCents: number) =>
      db
        .insert(tickets)
        .values({ number: 9000 + amountCents / 100, userId: trader.id, accountId: funded.id, type: "withdrawal", subject: "برداشت", amountCents, requestedAmountCents: amountCents, payoutMethod: "usdt_trc20", payoutAddress: "TQ1234567890abcdefghijklmnop" })
        .returning()
        .then((r) => r[0]);

    const first = await withdraw(1_600_00);
    await expect(approveTicket(db, { ticketId: first.id, adminId: admin.id, approvedAmount: "1250$x" })).rejects.toThrow("فقط با عدد");
    expect((await getTicketDetail(db, first.id))!.status).toBe("open");
    await approveTicket(db, { ticketId: first.id, adminId: admin.id, approvedAmount: "۱۳۰۰" });
    const paid = (await getTicketDetail(db, first.id))!;
    expect(paid).toMatchObject({ status: "approved", amountCents: 1_300_00, requestedAmountCents: 1_600_00 });
    const note = (await db.select().from(ticketMessages).where(eq(ticketMessages.ticketId, first.id))).find((m) => m.kind === "system")!;
    expect(note.body).toContain("۱٬۳۰۰");
    expect(note.body).toContain("۱٬۶۰۰");
    const cert = await claimCertificate(db, { ticketId: first.id, userId: trader.id, holderName: "Ali Rezaei" });
    const issuedOn = todayIso(paid.resolvedAt!);
    expect(cert).toMatchObject({ kind: "payout", amountCents: 1_300_00, accountSize: null, number: `GC-PW-${issuedOn.slice(2, 4)}${issuedOn.slice(5, 7)}-${String(first.number).padStart(4, "0")}` });
    expect(certificateText(cert).amount).toBe("1,300 $");
    const corrected = await saveCertificate(db, { ticketId: first.id, adminId: admin.id, holderName: "Ali Rezaei Moghaddam", issuedOn: "2027-01-05" });
    expect(corrected).toMatchObject({ amountCents: 1_300_00, holderName: "Ali Rezaei Moghaddam", issuedOn: "2027-01-05", version: 2 });

    const [next] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, funded.id));
    const second = await db
      .insert(tickets)
      .values({ number: 9999, userId: trader.id, accountId: next.id, type: "withdrawal", subject: "برداشت", amountCents: 500_00, payoutMethod: "usdt_trc20", payoutAddress: "TQ1234567890abcdefghijklmnop" })
      .returning()
      .then((r) => r[0]);
    await expect(saveCertificate(db, { ticketId: second.id, adminId: admin.id, holderName: "Ali Rezaei", issuedOn: "2027-02-01" })).rejects.toThrow("تأییدشده");
    await approveTicket(db, { ticketId: second.id, adminId: admin.id });
    expect((await getTicketDetail(db, second.id))!).toMatchObject({ amountCents: 500_00, certificate: null });
    const late = await saveCertificate(db, { ticketId: second.id, adminId: admin.id, holderName: "Ali Rezaei", issuedOn: "2027-02-01" });
    expect(late).toMatchObject({ kind: "payout", amountCents: 500_00, version: 1 });
    expect(await db.select().from(certificates).where(eq(certificates.userId, trader.id))).toHaveLength(3);
  });

  it("draws the picture at screen and print size, once per version", async () => {
    const [cert] = await db.select().from(certificates).where(eq(certificates.kind, "payout")).limit(1);
    const png = await renderCertificate(cert, 1);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1600, 1131]);
    const t0 = Date.now();
    expect((await renderCertificate(cert, 1)).equals(png)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(200);
    const big = await renderCertificate(cert, 2);
    expect([big.readUInt32BE(16), big.readUInt32BE(20)]).toEqual([3200, 2262]);
  }, 60_000);
});
