import { and, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { DEMO_USER_ID } from "./demo";
import { z } from "zod";
import type { Executor } from "@/server/db";
import { CHALLENGE_PHASES, orders, tickets, tradingAccounts, users } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { toAsciiDigits } from "@/lib/format";

export const registerSchema = z.object({
  name: z.string().trim().min(3, "نام و نام خانوادگی را کامل وارد کنید").max(80),
  email: z.string().trim().toLowerCase().email("ایمیل معتبر وارد کنید"),
  phone: z
    .string()
    .trim()
    .transform(toAsciiDigits)
    .refine((v) => /^09\d{9}$/.test(v), "شماره موبایل را به شکل ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید"),
  password: z.string().min(8, "رمز عبور باید حداقل ۸ کاراکتر باشد").max(100),
});

export async function registerUser(ex: Executor, raw: unknown) {
  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "اطلاعات معتبر نیست.");
  const { name, email, phone, password } = parsed.data;
  const [existing] = await ex.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) throw new DomainError("با این ایمیل قبلاً حساب کاربری ساخته شده است. وارد شوید.");
  const [user] = await ex
    .insert(users)
    .values({ name, email, phone, passwordHash: await hashPassword(password) })
    .returning({ id: users.id });
  return user;
}

export const BANNED_MESSAGE = "حساب کاربری شما مسدود شده است. برای پیگیری با پشتیبانی تماس بگیرید.";

export async function authenticate(ex: Executor, emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  const [user] = await ex.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user) {
    await hashPassword(password);
    throw new DomainError("ایمیل یا رمز عبور اشتباه است.");
  }
  if (!(await verifyPassword(password, user.passwordHash))) throw new DomainError("ایمیل یا رمز عبور اشتباه است.");
  if (user.bannedAt) throw new DomainError(BANNED_MESSAGE);
  return user;
}

export async function changePassword(ex: Executor, userId: string, current: string, next: string) {
  const [user] = await ex.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || !(await verifyPassword(current, user.passwordHash))) {
    throw new DomainError("رمز عبور فعلی اشتباه است.");
  }
  if (next.length < 8) throw new DomainError("رمز عبور جدید باید حداقل ۸ کاراکتر باشد.");
  await ex.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, userId));
}

export async function updateProfile(ex: Executor, userId: string, raw: { name: string; phone: string }) {
  const parsed = registerSchema.pick({ name: true, phone: true }).safeParse(raw);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "اطلاعات معتبر نیست.");
  await ex.update(users).set(parsed.data).where(eq(users.id, userId));
}

export async function listUsers(ex: Executor) {
  const accountCounts = ex
    .select({ userId: tradingAccounts.userId, n: count().as("n") })
    .from(tradingAccounts)
    .where(inArray(tradingAccounts.phase, CHALLENGE_PHASES))
    .groupBy(tradingAccounts.userId)
    .as("ac");
  const spent = ex
    .select({ userId: orders.userId, total: sql<number>`sum(${orders.amountCents})`.as("total") })
    .from(orders)
    .where(eq(orders.status, "paid"))
    .groupBy(orders.userId)
    .as("sp");
  const openTickets = ex
    .select({ userId: tickets.userId, n: count().as("open_n") })
    .from(tickets)
    .where(sql`${tickets.status} in ('open','in_review')`)
    .groupBy(tickets.userId)
    .as("ot");
  return ex
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      role: users.role,
      kycStatus: users.kycStatus,
      createdAt: users.createdAt,
      bannedAt: users.bannedAt,
      accounts: sql<number>`coalesce(${accountCounts.n}, 0)`,
      spentCents: sql<number>`coalesce(${spent.total}, 0)`,
      openTickets: sql<number>`coalesce(${openTickets.n}, 0)`,
    })
    .from(users)
    .leftJoin(accountCounts, eq(accountCounts.userId, users.id))
    .leftJoin(spent, eq(spent.userId, users.id))
    .leftJoin(openTickets, eq(openTickets.userId, users.id))
    .where(ne(users.id, DEMO_USER_ID))
    .orderBy(desc(users.createdAt));
}

export async function getUser(ex: Executor, id: string) {
  const [user] = await ex
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      role: users.role,
      kycStatus: users.kycStatus,
      createdAt: users.createdAt,
      bannedAt: users.bannedAt,
      banReason: users.banReason,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return user ?? null;
}

export async function setKycStatus(ex: Executor, userId: string, status: "none" | "pending" | "verified" | "rejected") {
  await ex.update(users).set({ kycStatus: status }).where(eq(users.id, userId));
}
