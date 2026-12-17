import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound, TriangleAlert } from "lucide-react";
import { db } from "@/server/db";
import { findResetToken } from "@/server/services/password-reset";
import { buttonClass } from "@/components/ui/button";
import { ResetPasswordForm } from "./reset-form";

export const metadata: Metadata = { title: "انتخاب رمز عبور تازه" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const reset = await findResetToken(db, token);
  if (!reset) {
    return (
      <div className="grid gap-6">
        <div>
          <span className="gem-warn mb-4 flex size-11 items-center justify-center rounded-2xl">
            <TriangleAlert className="size-5" aria-hidden />
          </span>
          <h1 className="font-display text-3xl">این لینک دیگر کار نمی‌کند</h1>
          <p className="mt-2 leading-8 text-ink-2">لینک بازیابی رمز فقط یک ساعت و یک بار معتبر است. یک لینک تازه درخواست بده.</p>
        </div>
        <Link href="/forgot-password" className={buttonClass("primary", "lg")}>
          درخواست لینک تازه
        </Link>
      </div>
    );
  }
  return (
    <div className="grid gap-8">
      <div>
        <span className="gem mb-4 flex size-11 items-center justify-center rounded-2xl">
          <KeyRound className="size-5" aria-hidden />
        </span>
        <h1 className="font-display text-3xl">رمز عبور تازه</h1>
        <p className="mt-2 text-ink-2">
          برای حساب <span className="ltr font-mono text-sm">{reset.email}</span>. بعد از ذخیره، همه دستگاه‌ها از حساب خارج می‌شوند.
        </p>
      </div>
      <ResetPasswordForm token={token} />
    </div>
  );
}
