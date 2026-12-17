import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { Gift, UserPlus } from "lucide-react";
import { getCurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { referrerByCode } from "@/server/services/referrals";
import { REFERRAL_COOKIE } from "@/lib/referral";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "ثبت‌نام" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string; ref?: string }> }) {
  const user = await getCurrentUser();
  const { next, ref } = await searchParams;
  if (user) redirect(next?.startsWith("/") ? next : "/dashboard");
  const inviter = await referrerByCode(db, ref || (await cookies()).get(REFERRAL_COOKIE)?.value);
  return (
    <div className="grid gap-8">
      <div>
        <span className="gem mb-4 flex size-11 items-center justify-center rounded-2xl">
          <UserPlus className="size-5" aria-hidden />
        </span>
        <h1 className="font-display text-3xl">ساخت حساب کاربری</h1>
        <p className="mt-2 text-ink-2">بعد از ثبت‌نام، چالش را انتخاب می‌کنی، قوانین را می‌پذیری و پرداخت می‌کنی.</p>
      </div>
      {inviter ? (
        <p className="flex items-center gap-2 rounded-2xl bg-brand-soft px-4 py-3 text-sm text-ink ring-1 ring-brand/25">
          <Gift className="size-4 shrink-0 text-brand" aria-hidden />
          <span>
            به دعوت <strong>{inviter.publicName}</strong> ثبت‌نام می‌کنی.
          </span>
        </p>
      ) : null}
      <RegisterForm next={next} referral={inviter?.code} />
      <p className="text-sm text-ink-2">
        قبلاً ثبت‌نام کرده‌ای؟{" "}
        <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"} className="font-semibold text-brand hover:underline">
          وارد شو
        </Link>
      </p>
    </div>
  );
}
