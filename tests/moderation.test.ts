import { beforeEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/server/db";
import { plans, positions, sessions, terminalSessions, tickets, tradingAccounts, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { assignCredentials, markPassed } from "@/server/services/accounts";
import { createTicket } from "@/server/services/tickets";
import { authenticate } from "@/server/services/users";
import { accountsToDelete, banUser, deleteTradingAccounts, unbanUser } from "@/server/services/moderation";
import { hashPassword } from "@/server/auth/password";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine } from "@/server/trading/engine";

let clock = Date.UTC(2026, 9, 7, 10, 0);
const quietFeed = (): Feed => ({
  id: "dukascopy",
  live: true,
  supports: () => true,
  setSymbols: () => {},
  onQuote: () => {},
  history: async () => [],
  status: () => ({ id: "dukascopy", connected: true, lastTickAt: null, error: null }),
  stop: () => {},
});

let seq = 0;
async function setup() {
  seq++;
  const [trader] = await db
    .insert(users)
    .values({ name: `m${seq}`, email: `m${seq}@mod.test`, passwordHash: await hashPassword("secret-123"), kycStatus: "verified" })
    .returning();
  const [admin] = await db.insert(users).values({ name: `ma${seq}`, email: `ma${seq}@mod.test`, passwordHash: "x", role: "admin" }).returning();
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش", accountSize: 10_000, priceCents: 9_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 })
    .returning();
  const { account } = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
  await assignCredentials(db, { accountId: account.id, adminId: admin.id, login: `7${String(seq).padStart(7, "0")}`, password: "pw-1234" });
  return { trader, admin, accountId: account.id };
}

let hub: MarketHub;
let engine: TradingEngine;
beforeEach(() => {
  clock = Date.UTC(2026, 9, 7, 10, 0);
  hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
  engine = new TradingEngine(hub, db, () => clock);
  hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
});

describe("banning a trader", () => {
  it("signs them out, keeps them out until unbanned, and closes their trades", async () => {
    const { trader, admin, accountId } = await setup();
    await db.insert(sessions).values({ id: `s-${trader.id}`, userId: trader.id, expiresAt: new Date(Date.now() + 86_400_000) });
    await db.insert(terminalSessions).values({ id: `t-${trader.id}`, accountId, expiresAt: new Date(Date.now() + 86_400_000) });
    hub.push({ symbol: "EURUSD", bid: 1.1, ask: 1.1001, time: clock });
    await engine.placeMarket(accountId, { symbol: "EURUSD", side: "buy", volume: 0.1, sl: null, tp: null });
    await engine.flush();

    await expect(banUser(db, { adminId: admin.id, userId: trader.id, reason: "" })).rejects.toThrow("دلیل");
    await expect(banUser(db, { adminId: admin.id, userId: admin.id, reason: "test" })).rejects.toThrow("خودتان");
    const busy = await banUser(db, { adminId: admin.id, userId: trader.id, reason: "حساب تکراری" });
    expect(busy).toEqual([accountId]);
    expect(await db.select().from(sessions).where(eq(sessions.userId, trader.id))).toHaveLength(0);
    expect(await db.select().from(terminalSessions).where(eq(terminalSessions.accountId, accountId))).toHaveLength(0);
    await expect(authenticate(db, trader.email, "secret-123")).rejects.toThrow("مسدود");
    await expect(authenticate(db, trader.email, "wrong-pass")).rejects.toThrow("اشتباه");

    expect(await engine.closeAllAsAdmin(accountId, "صاحب حساب مسدود شد")).toBe(0);
    await engine.flush();
    const [pos] = await db.select().from(positions).where(eq(positions.accountId, accountId));
    expect(pos).toMatchObject({ status: "closed", closeReason: "admin" });

    await unbanUser(db, { adminId: admin.id, userId: trader.id });
    await expect(authenticate(db, trader.email, "secret-123")).resolves.toMatchObject({ id: trader.id, bannedAt: null });
    await expect(unbanUser(db, { adminId: admin.id, userId: trader.id })).rejects.toThrow("مسدود نیست");
  });
});

describe("deleting a trading account", () => {
  it("removes it with the later-phase accounts issued from it and unlinks its tickets", async () => {
    const { trader, admin, accountId } = await setup();
    const p2 = await markPassed(db, { accountId, adminId: admin.id });
    const ticket = await createTicket(db, { userId: trader.id, type: "general", accountId, subject: "سؤال", body: "سؤال درباره حساب" });
    hub.push({ symbol: "EURUSD", bid: 1.1, ask: 1.1001, time: clock });
    await assignCredentials(db, { accountId: p2.id, adminId: admin.id, login: `6${String(seq).padStart(7, "0")}`, password: "pw-1234" });
    await engine.placeMarket(p2.id, { symbol: "EURUSD", side: "buy", volume: 0.1, sl: null, tp: null });

    expect((await accountsToDelete(db, p2.id)).map((a) => a.id)).toEqual([p2.id]);
    const all = await accountsToDelete(db, accountId);
    expect(all.map((a) => a.id)).toEqual([accountId, p2.id]);

    await engine.release(all.map((a) => a.id));
    await deleteTradingAccounts(db, { adminId: admin.id, accountId });
    expect(await db.select().from(tradingAccounts).where(inArray(tradingAccounts.id, [accountId, p2.id]))).toHaveLength(0);
    expect(await db.select().from(positions).where(eq(positions.accountId, p2.id))).toHaveLength(0);
    const [t] = await db.select().from(tickets).where(eq(tickets.id, ticket.id));
    expect(t.accountId).toBeNull();
    await expect(engine.snapshot(p2.id)).rejects.toThrow("حذف شده");
    await expect(deleteTradingAccounts(db, { adminId: admin.id, accountId })).rejects.toThrow("پیدا نشد");
  });
});
