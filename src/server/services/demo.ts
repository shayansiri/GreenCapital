import { randomBytes, randomInt } from "node:crypto";
import { and, eq, gt, inArray, lt, notExists } from "drizzle-orm";
import type { Executor } from "@/server/db";
import {
  balanceAdjustments,
  loginEvents,
  orders,
  plans,
  positions,
  terminalSessions,
  tickets,
  tradeOrders,
  tradingAccounts,
  users,
  type TradingAccount,
} from "@/server/db/schema";
import { encryptSecret } from "@/server/crypto";
import { PLATFORM, TERMS_VERSION } from "@/config/business";
import type { RulesSnapshot } from "@/lib/rules";


export const DEMO_USER_ID = "demo-system";
export const DEMO_PLAN_ID = "demo-plan";
export const DEMO_ORDER_ID = "demo-order";
export const DEMO_BALANCE = 10_000;
const GUEST_KEEP_MS = 24 * 60 * 60 * 1000;

const DEMO_RULES: RulesSnapshot = {
  planName: "حساب دمو",
  accountSize: DEMO_BALANCE,
  phase1Target: 0,
  phase2Target: 0,
  maxDailyLoss: 100,
  maxTotalLoss: 100,
  minTradingDays: 0,
  leverage: "1:100",
  profitSplit: 0,
  platform: PLATFORM.name,
};

export async function ensureDemoBase(ex: Executor) {
  const [order] = await ex.select({ id: orders.id }).from(orders).where(eq(orders.id, DEMO_ORDER_ID)).limit(1);
  if (order) return;
  await ex
    .insert(users)
    .values({ id: DEMO_USER_ID, name: "حساب دمو", email: "demo@demo.invalid", passwordHash: "!", role: "user" })
    .onConflictDoNothing();
  await ex
    .insert(plans)
    .values({
      id: DEMO_PLAN_ID,
      name: "حساب دمو",
      accountSize: DEMO_BALANCE,
      priceCents: 0,
      phase1Target: 0,
      phase2Target: 0,
      maxDailyLoss: 100,
      maxTotalLoss: 100,
      minTradingDays: 0,
      leverage: DEMO_RULES.leverage,
      profitSplit: 0,
      platform: PLATFORM.name,
      isActive: false,
      sortOrder: 9999,
    })
    .onConflictDoNothing();
  await ex
    .insert(orders)
    .values({
      id: DEMO_ORDER_ID,
      userId: DEMO_USER_ID,
      planId: DEMO_PLAN_ID,
      amountCents: 0,
      status: "demo",
      paymentMethod: "demo",
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: new Date(),
      rulesSnapshot: JSON.stringify(DEMO_RULES),
    })
    .onConflictDoNothing();
}

async function newDemoLogin(ex: Executor): Promise<string> {
  for (;;) {
    const login = `D${randomInt(1_000_000, 10_000_000)}`;
    const [taken] = await ex.select({ id: tradingAccounts.id }).from(tradingAccounts).where(eq(tradingAccounts.login, login)).limit(1);
    if (!taken) return login;
  }
}

export async function openDemoAccount(ex: Executor, userId: string | null, now = new Date()): Promise<TradingAccount> {
  if (userId) {
    const [mine] = await ex
      .select()
      .from(tradingAccounts)
      .where(and(eq(tradingAccounts.userId, userId), eq(tradingAccounts.phase, "demo")))
      .limit(1);
    if (mine) return mine;
  }
  await ensureDemoBase(ex);
  const [row] = await ex
    .insert(tradingAccounts)
    .values({
      userId: userId ?? DEMO_USER_ID,
      orderId: DEMO_ORDER_ID,
      planId: DEMO_PLAN_ID,
      phase: "demo",
      status: "active",
      login: await newDemoLogin(ex),
      passwordEnc: encryptSecret(randomBytes(9).toString("base64url")),
      server: PLATFORM.server,
      platform: PLATFORM.name,
      startingBalance: DEMO_BALANCE,
      balanceCents: DEMO_BALANCE * 100,
      balanceUpdatedAt: now,
      credentialsAssignedAt: now,
    })
    .returning();
  return row;
}

export async function findDemoAccount(ex: Executor, userId: string) {
  const [row] = await ex
    .select()
    .from(tradingAccounts)
    .where(and(eq(tradingAccounts.userId, userId), eq(tradingAccounts.phase, "demo")))
    .limit(1);
  return row ?? null;
}

export async function staleGuestDemos(ex: Executor, now = new Date()): Promise<string[]> {
  const rows = await ex
    .select({ id: tradingAccounts.id })
    .from(tradingAccounts)
    .where(
      and(
        eq(tradingAccounts.userId, DEMO_USER_ID),
        eq(tradingAccounts.phase, "demo"),
        lt(tradingAccounts.createdAt, new Date(+now - GUEST_KEEP_MS)),
        notExists(
          ex
            .select({ id: terminalSessions.id })
            .from(terminalSessions)
            .where(and(eq(terminalSessions.accountId, tradingAccounts.id), gt(terminalSessions.expiresAt, now))),
        ),
      ),
    );
  return rows.map((r) => r.id);
}

export async function deleteDemoAccounts(ex: Executor, ids: string[]) {
  if (!ids.length) return 0;
  return ex.transaction(async (tx) => {
    const demo = (
      await tx
        .select({ id: tradingAccounts.id })
        .from(tradingAccounts)
        .where(and(inArray(tradingAccounts.id, ids), eq(tradingAccounts.phase, "demo")))
    ).map((r) => r.id);
    if (!demo.length) return 0;
    await tx.delete(positions).where(inArray(positions.accountId, demo));
    await tx.delete(tradeOrders).where(inArray(tradeOrders.accountId, demo));
    await tx.delete(balanceAdjustments).where(inArray(balanceAdjustments.accountId, demo));
    await tx.delete(terminalSessions).where(inArray(terminalSessions.accountId, demo));
    await tx.update(tickets).set({ accountId: null }).where(inArray(tickets.accountId, demo));
    await tx.update(loginEvents).set({ accountId: null }).where(inArray(loginEvents.accountId, demo));
    await tx.delete(tradingAccounts).where(inArray(tradingAccounts.id, demo));
    return demo.length;
  });
}
