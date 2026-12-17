import Link from "next/link";
import { ArrowLeft, Clock, Eye } from "lucide-react";
import type { SessionUser } from "@/server/auth/session";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { ArenaTrophy, ctaClass, GoldText, StageLights } from "./arena";
import s from "./arena.module.css";
import { cn } from "@/lib/cn";

function SoonStage({ back }: { back: { href: string; label: string } }) {
  return (
    <section className={cn(s.stage, "flex min-h-[70svh] flex-col items-center justify-center px-4 py-20 text-center")}>
      <StageLights confetti={false} />
      <ArenaTrophy className="w-36 sm:w-44" />
      <div className={cn(s.glass, "mt-8 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-semibold tracking-[0.35em] text-[#f0c35a]")}>
        <Clock className="size-3.5" aria-hidden />
        TRADE JACKPOT
      </div>
      <h1 className="mt-5 font-display text-4xl sm:text-6xl">
        <GoldText>به‌زودی</GoldText>
      </h1>
      <p className="mt-4 max-w-xl text-sm leading-8 text-[#f4efe2]/70">
        تورنومنت ترید جک‌پات به‌زودی فعال می‌شود. به‌محض باز شدن، همین‌جا و در منوی سایت در دسترس خواهد بود.
      </p>
      <Link href={back.href} className={cn(ctaClass, "mt-8")}>
        {back.label}
        <ArrowLeft className="size-5" aria-hidden />
      </Link>
    </section>
  );
}

export function JackpotSoonPage({ user }: { user: SessionUser | null }) {
  return (
    <>
      <SiteHeader user={user} />
      <main className={s.page}>
        <SoonStage back={user ? { href: "/dashboard", label: "داشبورد من" } : { href: "/", label: "صفحه اصلی" }} />
      </main>
      <SiteFooter />
    </>
  );
}

export function JackpotSoonPanel() {
  return (
    <div className={cn("theme-arena", s.page, "-mx-4 -mt-6 -mb-6 overflow-hidden sm:mx-0 sm:mt-0 sm:mb-0 sm:rounded-[28px]")}>
      <SoonStage back={{ href: "/dashboard", label: "نمای کلی داشبورد" }} />
    </div>
  );
}

export function JackpotAdminPreview({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 border-b border-[#f0c35a]/30 bg-[#f0c35a]/12 px-4 py-2.5 text-xs leading-6 text-[#f0c35a]", className)}>
      <Eye className="size-4 shrink-0" aria-hidden />
      <span>
        پیش‌نمایش مدیر: ترید جک‌پات «به‌زودی» است و کاربران این صفحه را نمی‌بینند.{" "}
        <Link href="/admin/tournaments" className="font-semibold underline">
          فعال‌سازی در پنل مدیریت
        </Link>
      </span>
    </div>
  );
}
