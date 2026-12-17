import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LogIn } from "lucide-react";
import { getCurrentUser } from "@/server/auth/session";
import { LoginForm } from "./login-form";
import { Notice } from "@/components/ui/notice";

export const metadata: Metadata = { title: "ورود" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "admin" ? "/admin" : "/dashboard");
  const { next, reset } = await searchParams;
  return (
    <div className="grid gap-8">
      <div>
        <span className="gem mb-4 flex size-11 items-center justify-center rounded-2xl">
          <LogIn className="size-5 -scale-x-100" aria-hidden />
        </span>
        <h1 className="font-display text-3xl">ورود به گرین کپیتال</h1>
        <p className="mt-2 text-ink-2">اطلاعات حساب‌های معاملاتی، تیکت‌ها و برداشت‌هایت در داشبورد است.</p>
      </div>
      {reset ? <Notice>رمز عبور تازه ذخیره شد. با آن وارد شو.</Notice> : null}
      <LoginForm next={next} />
      <p className="text-sm text-ink-2">
        حساب کاربری نداری؟{" "}
        <Link href={next ? `/register?next=${encodeURIComponent(next)}` : "/register"} className="font-semibold text-brand hover:underline">
          ثبت‌نام کن
        </Link>
      </p>
    </div>
  );
}
