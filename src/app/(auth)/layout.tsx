import Image from "next/image";
import Link from "next/link";
import { ArrowRight, LockKeyhole, Wallet } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Float } from "@/components/ui/art";
import lock from "@/assets/landing/auth-lock.webp";
import { db } from "@/server/db";
import { listPlans } from "@/server/services/plans";
import { splitLabel } from "@/lib/public-plan";
import { sizeLabel } from "@/lib/format";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const plans = await listPlans(db, { activeOnly: true });
  const split = splitLabel(plans);
  const maxSize = plans.length ? Math.max(...plans.map((p) => p.accountSize)) : null;
  return (
    <div className="relative isolate grid min-h-dvh overflow-x-clip bg-paper lg:grid-cols-[1fr_minmax(0,38rem)]">
      <div aria-hidden className="glow-spot -top-48 right-[6%] -z-10 size-[40rem] max-lg:hidden" />
      <div aria-hidden className="glow-spot -bottom-40 right-[30%] -z-10 size-[32rem] max-lg:hidden" />

      <div className="flex min-w-0 flex-col px-4 py-5 sm:px-10">
        <div className="flex items-center justify-between">
          <Link href="/" aria-label="صفحه اصلی">
            <Logo />
          </Link>
          <ThemeToggle className="text-ink" />
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-8 sm:py-10">
          <div className="glass rounded-[1.75rem] p-6 sm:p-8">{children}</div>
        </div>
        <Link href="/" className="mx-auto inline-flex items-center gap-1 text-xs text-muted hover:text-brand">
          <ArrowRight className="size-3.5" aria-hidden />
          بازگشت به سایت
        </Link>
      </div>

      <aside className="sticky top-0 hidden h-dvh p-4 ps-0 lg:block">
        <div className="relative isolate flex h-full flex-col overflow-hidden rounded-[2rem] bg-stage text-on-evergreen shadow-[0_40px_80px_-40px_rgb(4_18_11/0.9)]">
          <Image
            src={lock}
            alt="قفل شیشه‌ای سبز با نشان گرین کپیتال، میان شکل‌های شیشه‌ای"
            sizes="(min-width: 1024px) 600px, 1px"
            loading="eager"
            fetchPriority="high"
            className="absolute inset-x-0 top-0 -z-20 h-[84%] w-full object-cover object-[50%_42%] select-none [mask-image:linear-gradient(to_bottom,#000_62%,transparent)]"
            draggable={false}
          />
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-[2rem] ring-1 ring-white/10 ring-inset" />
          <Float className="absolute top-[9%] right-8" duration={8}>
            <div className="glass-dark flex items-center gap-3 rounded-2xl p-3 pe-4">
              <span className="gem flex size-9 items-center justify-center rounded-xl">
                <LockKeyhole className="size-4" aria-hidden />
              </span>
              <span className="grid leading-tight">
                <span className="text-sm font-semibold">رمز حساب‌ها رمزنگاری‌شده</span>
                <span className="text-[0.7rem] text-on-evergreen-muted">فقط خودت در داشبورد می‌بینی</span>
              </span>
            </div>
          </Float>
          <Float className="absolute top-[44%] left-8" duration={9} delay={1.1}>
            <div className="glass-dark flex items-center gap-3 rounded-2xl p-3 pe-4">
              <span className="gem-gold flex size-9 items-center justify-center rounded-xl">
                <Wallet className="size-4" aria-hidden />
              </span>
              <span className="grid leading-tight">
                <span className="text-sm font-semibold">سهم سود {split}</span>
                <span className="text-[0.7rem] text-on-evergreen-muted">برداشت با تتر (USDT)</span>
              </span>
            </div>
          </Float>
          <div className="mt-auto grid gap-6 p-10">
            <p className="font-display text-[2rem] leading-[1.5]">
              مهارتت را ثابت کن؛
              <br />
              <span className="text-glass-gradient">سرمایه‌اش با ما.</span>
            </p>
            <dl className="grid grid-cols-3 gap-2.5">
              {[
                ["سهم سود", split],
                ["سایز حساب", maxSize ? `تا ${sizeLabel(maxSize)}` : "—"],
                ["محدودیت زمانی", "ندارد"],
              ].map(([k, v]) => (
                <div key={k} className="glass-dark min-w-0 rounded-2xl px-3.5 py-3">
                  <dt className="truncate text-xs text-on-evergreen-muted">{k}</dt>
                  <dd className="mt-1 font-display text-base whitespace-nowrap">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </aside>
    </div>
  );
}
