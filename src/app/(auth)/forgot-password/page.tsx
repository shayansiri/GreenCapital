import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { ForgotPasswordForm } from "./forgot-form";

export const metadata: Metadata = { title: "بازیابی رمز عبور" };

export default function ForgotPasswordPage() {
  return (
    <div className="grid gap-8">
      <div>
        <span className="gem mb-4 flex size-11 items-center justify-center rounded-2xl">
          <KeyRound className="size-5" aria-hidden />
        </span>
        <h1 className="font-display text-3xl">رمز عبور را فراموش کرده‌ای؟</h1>
        <p className="mt-2 text-ink-2">ایمیل حسابت را بنویس تا لینک انتخاب رمز تازه برایت فرستاده شود.</p>
      </div>
      <ForgotPasswordForm />
      <p className="text-sm text-ink-2">
        رمزت یادت آمد؟{" "}
        <Link href="/login" className="font-semibold text-brand hover:underline">
          وارد شو
        </Link>
      </p>
    </div>
  );
}
