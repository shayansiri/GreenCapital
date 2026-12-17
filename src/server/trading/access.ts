import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/server/db";
import { terminalSessions, tradingAccounts, users } from "@/server/db/schema";
import { getCurrentUser } from "@/server/auth/session";
import { decryptSecret, sha256 } from "@/server/crypto";
import { DomainError } from "@/lib/errors";

const COOKIE = "sabz_terminal";
const SESSION_DAYS = 7;

export type TerminalAccess = {
  accountId: string;
  canTrade: boolean;
  viewer: "owner" | "credentials" | "admin";
};

export async function verifyAccountCredentials(login: string, password: string): Promise<string> {
  const [account] = await db
    .select({ id: tradingAccounts.id, passwordEnc: tradingAccounts.passwordEnc, bannedAt: users.bannedAt })
    .from(tradingAccounts)
    .innerJoin(users, eq(users.id, tradingAccounts.userId))
    .where(eq(tradingAccounts.login, login.trim()))
    .limit(1);
  let ok = false;
  if (account?.passwordEnc) {
    try {
      const a = Buffer.from(decryptSecret(account.passwordEnc));
      const b = Buffer.from(password);
      ok = a.length === b.length && timingSafeEqual(a, b);
    } catch {
      ok = false;
    }
  }
  if (!account || !ok) throw new DomainError("شماره حساب یا رمز عبور اشتباه است.");
  if (account.bannedAt) throw new DomainError("صاحب این حساب مسدود شده است و ورود به پلتفرم ممکن نیست.");
  return account.id;
}

export async function createTerminalSession(accountId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(terminalSessions).values({ id: sha256(token), accountId, expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function endTerminalSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(terminalSessions).where(eq(terminalSessions.id, sha256(token)));
  jar.delete(COOKIE);
}

export async function terminalSessionAccount(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ accountId: terminalSessions.accountId })
    .from(terminalSessions)
    .where(and(eq(terminalSessions.id, sha256(token)), gt(terminalSessions.expiresAt, new Date())))
    .limit(1);
  return row?.accountId ?? null;
}

export async function terminalAccess(accountId: string): Promise<TerminalAccess | null> {
  const [account] = await db
    .select({ id: tradingAccounts.id, userId: tradingAccounts.userId, login: tradingAccounts.login, ownerBanned: users.bannedAt })
    .from(tradingAccounts)
    .innerJoin(users, eq(users.id, tradingAccounts.userId))
    .where(eq(tradingAccounts.id, accountId))
    .limit(1);
  if (!account?.login) return null;
  const user = await getCurrentUser();
  if (account.ownerBanned) return user?.role === "admin" ? { accountId, canTrade: false, viewer: "admin" } : null;
  if (user && user.id === account.userId) return { accountId, canTrade: true, viewer: "owner" };
  if ((await terminalSessionAccount()) === accountId) return { accountId, canTrade: true, viewer: "credentials" };
  if (user?.role === "admin") return { accountId, canTrade: false, viewer: "admin" };
  return null;
}

export async function sameOrigin(): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return true;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
