import { and, desc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { loginEvents, tradingAccounts, users, type LoginKind } from "@/server/db/schema";
import type { ClientInfo } from "@/server/request";

export async function recordLogin(ex: Executor, entry: { userId: string; kind: LoginKind; accountId?: string | null } & ClientInfo) {
  try {
    await ex.insert(loginEvents).values({
      userId: entry.userId,
      kind: entry.kind,
      accountId: entry.accountId ?? null,
      ip: entry.ip,
      userAgent: entry.userAgent,
      deviceId: entry.deviceId ?? null,
      fingerprint: entry.fingerprint ?? null,
      hardwareId: entry.hardwareId ?? null,
    });
  } catch (e) {
    console.error("[logins] could not record a sign-in", e);
  }
}

export async function listLogins(ex: Executor, userId: string, limit = 25) {
  return ex
    .select({
      id: loginEvents.id,
      kind: loginEvents.kind,
      ip: loginEvents.ip,
      userAgent: loginEvents.userAgent,
      deviceId: loginEvents.deviceId,
      fingerprint: loginEvents.fingerprint,
      hardwareId: loginEvents.hardwareId,
      createdAt: loginEvents.createdAt,
      accountLogin: tradingAccounts.login,
    })
    .from(loginEvents)
    .leftJoin(tradingAccounts, eq(tradingAccounts.id, loginEvents.accountId))
    .where(eq(loginEvents.userId, userId))
    .orderBy(desc(loginEvents.createdAt))
    .limit(limit);
}

export async function sharedIpUsers(ex: Executor, userId: string) {
  const mine = await ex
    .selectDistinct({ ip: loginEvents.ip })
    .from(loginEvents)
    .where(and(eq(loginEvents.userId, userId), isNotNull(loginEvents.ip)));
  const ips = mine.map((r) => r.ip).filter((ip): ip is string => Boolean(ip));
  if (ips.length === 0) return [];
  const rows = await ex
    .selectDistinct({ userId: users.id, name: users.name, email: users.email, ip: loginEvents.ip })
    .from(loginEvents)
    .innerJoin(users, eq(users.id, loginEvents.userId))
    .where(and(inArray(loginEvents.ip, ips), ne(loginEvents.userId, userId)));
  const byUser = new Map<string, { userId: string; name: string; email: string; ips: string[] }>();
  for (const r of rows) {
    const u = byUser.get(r.userId) ?? { userId: r.userId, name: r.name, email: r.email, ips: [] };
    if (r.ip && !u.ips.includes(r.ip)) u.ips.push(r.ip);
    byUser.set(r.userId, u);
  }
  return [...byUser.values()];
}

export async function lastLogins(ex: Executor, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, { ip: string | null; userAgent: string | null; createdAt: Date }>();
  const rows = await ex
    .select({ userId: loginEvents.userId, ip: loginEvents.ip, userAgent: loginEvents.userAgent, createdAt: loginEvents.createdAt })
    .from(loginEvents)
    .where(inArray(loginEvents.userId, userIds))
    .orderBy(desc(loginEvents.createdAt));
  const out = new Map<string, { ip: string | null; userAgent: string | null; createdAt: Date }>();
  for (const r of rows) if (!out.has(r.userId)) out.set(r.userId, r);
  return out;
}
