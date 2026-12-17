import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Executor } from "@/server/db";
import {
  certificates,
  balanceAdjustments,
  loginEvents,
  positions,
  sessions,
  terminalSessions,
  tickets,
  tradeOrders,
  tradingAccounts,
  users,
  type TradingAccount,
} from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { PHASE_LABEL } from "@/lib/labels";
import { logActivity } from "./activity";

export async function banUser(ex: Executor, input: { adminId: string; userId: string; reason: string }, now = new Date()) {
  const reason = input.reason.trim();
  if (reason.length < 3) throw new DomainError("دلیل مسدود کردن را بنویسید.");
  if (input.userId === input.adminId) throw new DomainError("نمی‌توانید حساب خودتان را مسدود کنید.");
  const [user] = await ex.select().from(users).where(eq(users.id, input.userId)).limit(1);
  if (!user) throw new DomainError("کاربر پیدا نشد.");
  if (user.role === "admin") throw new DomainError("حساب مدیر را نمی‌توان مسدود کرد.");
  if (user.bannedAt) throw new DomainError("این کاربر قبلاً مسدود شده است.");
  const accounts = await ex.select({ id: tradingAccounts.id }).from(tradingAccounts).where(eq(tradingAccounts.userId, user.id));
  const ids = accounts.map((a) => a.id);
  await ex.transaction(async (tx) => {
    await tx.update(users).set({ bannedAt: now, banReason: reason }).where(eq(users.id, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    if (ids.length) await tx.delete(terminalSessions).where(inArray(terminalSessions.accountId, ids));
    await logActivity(tx, {
      actorId: input.adminId,
      action: "user.banned",
      entityType: "user",
      entityId: user.id,
      summary: `کاربر ${user.name} مسدود شد: ${reason}`,
    });
  });
  if (!ids.length) return [];
  const [open, pending] = await Promise.all([
    ex.selectDistinct({ id: positions.accountId }).from(positions).where(and(inArray(positions.accountId, ids), eq(positions.status, "open"))),
    ex.selectDistinct({ id: tradeOrders.accountId }).from(tradeOrders).where(and(inArray(tradeOrders.accountId, ids), eq(tradeOrders.status, "pending"))),
  ]);
  return [...new Set([...open, ...pending].map((r) => r.id))];
}

export async function unbanUser(ex: Executor, input: { adminId: string; userId: string }) {
  const [user] = await ex
    .update(users)
    .set({ bannedAt: null, banReason: null })
    .where(and(eq(users.id, input.userId), isNotNull(users.bannedAt)))
    .returning();
  if (!user) throw new DomainError("این کاربر مسدود نیست.");
  await logActivity(ex, {
    actorId: input.adminId,
    action: "user.unbanned",
    entityType: "user",
    entityId: user.id,
    summary: `مسدودیت کاربر ${user.name} برداشته شد`,
  });
  return user;
}

export async function accountsToDelete(ex: Executor, accountId: string): Promise<TradingAccount[]> {
  const [root] = await ex.select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).limit(1);
  if (!root) return [];
  const chain = await ex.select().from(tradingAccounts).where(eq(tradingAccounts.orderId, root.orderId));
  const out = [root];
  for (let i = 0; i < out.length; i++) {
    for (const a of chain) if (a.parentId === out[i].id) out.push(a);
  }
  return out;
}

export async function deleteTradingAccounts(ex: Executor, input: { adminId: string; accountId: string }) {
  const list = await accountsToDelete(ex, input.accountId);
  if (!list.length) throw new DomainError("حساب معاملاتی پیدا نشد.");
  const ids = list.map((a) => a.id);
  const [owner] = await ex.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, list[0].userId)).limit(1);
  await ex.transaction(async (tx) => {
    await tx.delete(positions).where(inArray(positions.accountId, ids));
    await tx.delete(tradeOrders).where(inArray(tradeOrders.accountId, ids));
    await tx.delete(balanceAdjustments).where(inArray(balanceAdjustments.accountId, ids));
    await tx.delete(terminalSessions).where(inArray(terminalSessions.accountId, ids));
    await tx.update(tickets).set({ accountId: null }).where(inArray(tickets.accountId, ids));
    await tx.update(loginEvents).set({ accountId: null }).where(inArray(loginEvents.accountId, ids));
    await tx.update(certificates).set({ accountId: null }).where(inArray(certificates.accountId, ids));
    await tx.update(tradingAccounts).set({ parentId: null }).where(inArray(tradingAccounts.id, ids));
    await tx.delete(tradingAccounts).where(inArray(tradingAccounts.id, ids));
    const names = list.map((a) => `${PHASE_LABEL[a.phase]}${a.login ? ` #${a.login}` : ""}`).join("، ");
    await logActivity(tx, {
      actorId: input.adminId,
      action: "account.deleted",
      entityType: "user",
      entityId: list[0].userId,
      summary: `حساب معاملاتی ${names} ${owner ? `کاربر ${owner.name} ` : ""}حذف شد`,
    });
  });
  return list;
}
