"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { db } from "@/server/db";
import { createSession, destroySession, getCurrentUser } from "@/server/auth/session";
import { authenticate, registerUser } from "@/server/services/users";
import { allow } from "@/server/rate-limit";
import { clientInfo, clientIp, siteOrigin } from "@/server/request";
import { requestPasswordReset, resetPassword } from "@/server/services/password-reset";
import { DomainError } from "@/lib/errors";
import { recordLogin } from "@/server/services/logins";
import { attachReferrer, referrerByCode } from "@/server/services/referrals";
import { REFERRAL_COOKIE } from "@/lib/referral";
import { guard, str, type ActionState } from "./state";

function safeNext(value: string): string | null {
  return value.startsWith("/") && !value.startsWith("//") ? value : null;
}

export async function loginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let target = "/dashboard";
  const result = await guard(async () => {
    const email = str(fd, "email");
    if (!(await allow(`login:${await clientIp()}:${email.toLowerCase()}`, 8, 10 * 60 * 1000))) {
      return { error: "تعداد تلاش‌ها زیاد بود. چند دقیقه بعد دوباره امتحان کنید." };
    }
    const user = await authenticate(db, email, str(fd, "password"));
    await createSession(user.id);
    await recordLogin(db, { userId: user.id, kind: "site", ...(await clientInfo()) });
    target = user.role === "admin" ? "/admin" : (safeNext(str(fd, "next")) ?? "/dashboard");
  });
  if (result.error) return result;
  redirect(target);
}

export async function registerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let target = "/dashboard";
  const result = await guard(async () => {
    if (!(await allow(`register:${await clientIp()}`, 10, 60 * 60 * 1000))) {
      return { error: "تعداد ثبت‌نام‌ها از این شبکه زیاد بود. کمی بعد دوباره امتحان کنید." };
    }
    const typed = str(fd, "ref").trim();
    if (typed && !(await referrerByCode(db, typed))) {
      return { error: "کد معرف معتبر نیست؛ آن را بررسی کن یا خالی بگذار." };
    }
    const user = await registerUser(db, {
      name: str(fd, "name"),
      email: str(fd, "email"),
      phone: str(fd, "phone"),
      password: str(fd, "password"),
    });
    await createSession(user.id);
    await recordLogin(db, { userId: user.id, kind: "register", ...(await clientInfo()) });
    const jar = await cookies();
    const code = fd.has("ref") ? typed : jar.get(REFERRAL_COOKIE)?.value;
    await attachReferrer(db, user.id, code);
    jar.delete(REFERRAL_COOKIE);
    target = safeNext(str(fd, "next")) ?? "/dashboard";
  });
  if (result.error) return result;
  redirect(target);
}

export async function forgotPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ip = await clientIp();
  if (!(await allow(`forgot:${ip}`, 6, 15 * 60 * 1000))) {
    return { error: "تعداد درخواست‌ها زیاد بود. چند دقیقه بعد دوباره امتحان کنید." };
  }
  const email = str(fd, "email").trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "ایمیل معتبر وارد کنید." };
  try {
    await requestPasswordReset(db, email, { ip, origin: await siteOrigin() });
  } catch (e) {
    console.error("[auth] could not send the password reset email", e);
  }
  return {
    ok: true,
    message: "اگر این ایمیل در گرین کپیتال ثبت شده باشد، لینک انتخاب رمز تازه به آن فرستاده شد. لینک تا یک ساعت معتبر است؛ پوشه اسپم را هم نگاه کنید.",
  };
}

export async function resetPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const result = await guard(async () => {
    const password = str(fd, "password");
    if (password !== str(fd, "confirm")) throw new DomainError("تکرار رمز عبور با خود رمز یکی نیست.");
    await resetPassword(db, str(fd, "token"), password);
  });
  if (result.error) return result;
  redirect("/login?reset=1");
}

export async function logoutAction() {
  const user = await getCurrentUser();
  if (user) await recordLogin(db, { userId: user.id, kind: "logout", ...(await clientInfo()) });
  await destroySession();
  redirect("/");
}
