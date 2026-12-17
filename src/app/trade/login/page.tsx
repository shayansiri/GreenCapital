import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { CandlestickChart } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { TerminalLoginForm } from "./login-form";
import lock from "@/assets/landing/auth-lock.webp";

export const metadata: Metadata = { title: "ورود به پلتفرم معاملاتی" };

export default async function TerminalLoginPage({ searchParams }: { searchParams: Promise<{ login?: string }> }) {
  const { login } = await searchParams;
  return (
    <div className="relative isolate grid min-h-dvh overflow-hidden bg-stage text-on-evergreen lg:grid-cols-[1fr_1fr]">
      <div aria-hidden className="pointer-events-none absolute -top-40 right-[10%] -z-10 size-[38rem] rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.18),transparent)]" />
      <div className="absolute top-4 left-4 z-10">
        <ThemeToggle />
      </div>

      <div className="relative flex flex-col items-center justify-center px-4 py-10">
        <div className="mb-6 flex justify-center">
          <Link href="/" aria-label="گرین کپیتال">
            <Logo tone="light" />
          </Link>
        </div>
        <Image
          src={lock}
          alt=""
          sizes="(min-width: 1024px) 1px, 320px"
          loading="eager"
          className="mb-2 h-auto w-56 select-none [mask-image:radial-gradient(ellipse_60%_55%_at_50%_45%,#000_55%,transparent_100%)] lg:hidden"
          draggable={false}
        />
        <div className="card w-full max-w-md rounded-[1.75rem] p-6 text-ink shadow-[0_40px_80px_-40px_rgb(0_0_0/0.9)] ring-1 ring-white/10 sm:p-8">
          <div className="mb-6">
            <span className="gem mb-4 flex size-11 items-center justify-center rounded-2xl">
              <CandlestickChart className="size-5" aria-hidden />
            </span>
            <h1 className="font-display text-2xl">پلتفرم معاملاتی گرین تریدر</h1>
            <p className="mt-1.5 text-sm leading-7 text-ink-2">با شماره حساب و رمز عبوری که برای چالش شما تخصیص داده شده وارد شوید.</p>
          </div>
          <TerminalLoginForm login={login} />
          <p className="mt-6 text-sm text-ink-2">
            در سایت وارد شده‌اید؟{" "}
            <Link href="/trade" className="font-semibold text-brand hover:underline">
              حساب‌های من
            </Link>
          </p>
        </div>
      </div>

      <div className="relative hidden items-center justify-center p-8 lg:flex">
        <Image
          src={lock}
          alt="قفل شیشه‌ای سبز با نشان گرین کپیتال، میان شکل‌های شیشه‌ای"
          sizes="(min-width: 1024px) 50vw, 1px"
          loading="eager"
          fetchPriority="high"
          className="h-auto max-h-[92dvh] w-auto max-w-full select-none [mask-image:radial-gradient(ellipse_62%_60%_at_50%_46%,#000_58%,transparent_100%)]"
          draggable={false}
        />
      </div>
    </div>
  );
}
