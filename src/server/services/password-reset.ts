import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { passwordResets, sessions, users } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { sha256 } from "@/server/crypto";
import { hashPassword } from "@/server/auth/password";
import { sendMail } from "@/server/mail";
import { BRAND } from "@/config/business";
import { logActivity } from "./activity";

const VALID_MS = 60 * 60 * 1000;
const RESEND_MS = 2 * 60 * 1000;

async function newToken(ex: Executor, userId: string, meta: { ip?: string | null; createdBy?: string | null }, now: number) {
  const token = randomBytes(32).toString("base64url");
  await ex.insert(passwordResets).values({
    userId,
    tokenHash: sha256(token),
    expiresAt: new Date(now + VALID_MS),
    requestedIp: meta.ip ?? null,
    createdBy: meta.createdBy ?? null,
    createdAt: new Date(now),
  });
  return token;
}

const linkFor = (origin: string, token: string) => `${origin.replace(/\/$/, "")}/reset-password?token=${token}`;

function resetEmail(name: string, link: string) {
  const text = `سلام ${name}،

برای انتخاب رمز عبور تازه این لینک را باز کنید. لینک تا یک ساعت و فقط یک بار کار می‌کند:
${link}

اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید؛ رمز فعلی شما تغییر نمی‌کند.

${BRAND.name}`;
  const html = `<div dir="rtl" style="font-family:Tahoma,sans-serif;line-height:2;color:#0c2318">
<p>سلام ${escapeHtml(name)}،</p>
<p>برای انتخاب رمز عبور تازه روی دکمه زیر بزنید. لینک تا یک ساعت و فقط یک بار کار می‌کند.</p>
<p><a href="${link}" style="display:inline-block;background:#14704a;color:#fff;padding:10px 22px;border-radius:10px;text-decoration:none">انتخاب رمز عبور تازه</a></p>
<p style="color:#687f71;font-size:13px">اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید؛ رمز فعلی شما تغییر نمی‌کند.</p>
<p>${escapeHtml(BRAND.name)}</p></div>`;
  return { text, html };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export async function requestPasswordReset(ex: Executor, emailRaw: string, meta: { ip?: string | null; origin: string }, now = Date.now()) {
  const email = emailRaw.trim().toLowerCase();
  const [user] = email ? await ex.select().from(users).where(eq(users.email, email)).limit(1) : [];
  if (!user) return null;
  const [recent] = await ex
    .select({ id: passwordResets.id })
    .from(passwordResets)
    .where(and(eq(passwordResets.userId, user.id), gt(passwordResets.createdAt, new Date(now - RESEND_MS))))
    .limit(1);
  if (recent) return null;
  const link = linkFor(meta.origin, await newToken(ex, user.id, { ip: meta.ip }, now));
  await sendMail({ to: user.email, subject: `بازیابی رمز عبور ${BRAND.name}`, ...resetEmail(user.name, link) });
  await logActivity(ex, { actorId: user.id, action: "password_reset.requested", entityType: "user", entityId: user.id, summary: "لینک بازیابی رمز عبور درخواست شد" });
  return link;
}

export async function adminResetLink(ex: Executor, adminId: string, userId: string, origin: string, now = Date.now()) {
  const [user] = await ex.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new DomainError("کاربر پیدا نشد.");
  const link = linkFor(origin, await newToken(ex, user.id, { createdBy: adminId }, now));
  await logActivity(ex, { actorId: adminId, action: "password_reset.link_created", entityType: "user", entityId: user.id, summary: `لینک بازیابی رمز برای ${user.name} ساخته شد` });
  return link;
}

export async function findResetToken(ex: Executor, token: string, now = Date.now()) {
  if (!token) return null;
  const [row] = await ex
    .select({ id: passwordResets.id, userId: passwordResets.userId, email: users.email })
    .from(passwordResets)
    .innerJoin(users, eq(users.id, passwordResets.userId))
    .where(and(eq(passwordResets.tokenHash, sha256(token)), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, new Date(now))))
    .orderBy(desc(passwordResets.createdAt))
    .limit(1);
  return row ?? null;
}

export async function resetPassword(ex: Executor, token: string, password: string, now = Date.now()) {
  if (password.length < 8) throw new DomainError("رمز عبور باید حداقل ۸ کاراکتر باشد.");
  if (password.length > 100) throw new DomainError("رمز عبور طولانی‌تر از حد مجاز است.");
  const reset = await findResetToken(ex, token, now);
  if (!reset) throw new DomainError("این لینک نامعتبر است یا منقضی شده. دوباره درخواست بازیابی رمز بدهید.");
  const passwordHash = await hashPassword(password);
  await ex.transaction(async (tx) => {
    const used = await tx
      .update(passwordResets)
      .set({ usedAt: new Date(now) })
      .where(and(eq(passwordResets.userId, reset.userId), isNull(passwordResets.usedAt)))
      .returning({ id: passwordResets.id });
    if (!used.some((u) => u.id === reset.id)) throw new DomainError("این لینک قبلاً استفاده شده است.");
    await tx.update(users).set({ passwordHash }).where(eq(users.id, reset.userId));
    await tx.delete(sessions).where(eq(sessions.userId, reset.userId));
    await logActivity(tx, { actorId: reset.userId, action: "password_reset.done", entityType: "user", entityId: reset.userId, summary: "رمز عبور با لینک بازیابی تغییر کرد" });
  });
  return reset.email;
}
