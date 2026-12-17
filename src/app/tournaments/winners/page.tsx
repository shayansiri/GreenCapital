import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Crown } from "lucide-react";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { hallOfFame } from "@/server/services/tournament-certificates";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { ArenaTrophy, GoldText, StageLights } from "@/components/tournament/arena/arena";
import { HallOfFame } from "@/components/tournament/arena/hall-of-fame";
import { JackpotAdminPreview, JackpotSoonPage } from "@/components/tournament/arena/soon";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";
import s from "@/components/tournament/arena/arena.module.css";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "تالار افتخارات ترید جک‌پات",
  description: "برندگان همه دوره‌های تورنومنت ترید جک‌پات گرین کپیتال و گواهی برنده شدنشان.",
};

export default async function WinnersPage() {
  const [user, { comingSoon }] = await Promise.all([getCurrentUser(), getJackpotVisibility(db)]);
  if (comingSoon && user?.role !== "admin") return <JackpotSoonPage user={user} />;
  const list = await hallOfFame(db);
  return (
    <>
      <SiteHeader user={user} />
      <main className={s.page}>
        {comingSoon ? <JackpotAdminPreview /> : null}
        <section className={cn(s.stage, "px-4 pt-14 pb-16 text-center sm:pt-20")}>
          <StageLights />
          <div className="mx-auto flex max-w-2xl flex-col items-center">
            <Link href="/tournaments" className="mb-6 inline-flex items-center gap-1.5 text-xs text-[#f4efe2]/60 hover:text-[#f0c35a]">
              <ArrowRight className="size-3.5" aria-hidden />
              تورنومنت ترید جک‌پات
            </Link>
            <div className={cn(s.glass, "inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-semibold tracking-[0.35em] text-[#f0c35a]")}>
              <Crown className="size-3.5" aria-hidden />
              HALL OF FAME
              <Crown className="size-3.5" aria-hidden />
            </div>
            <ArenaTrophy className="mt-6 w-28 sm:w-36" />
            <h1 className="mt-6 font-display text-4xl sm:text-6xl">
              <GoldText>تالار افتخارات</GoldText>
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-8 text-[#f4efe2]/70">
              برندگان همه دوره‌های ترید جک‌پات و گواهی برنده شدنشان. هر برنده خودش تصمیم می‌گیرد گواهی‌اش اینجا نمایش داده شود.
            </p>
          </div>
        </section>
        <section className="px-4 pt-6 pb-20 sm:pb-24">
          {list.length ? (
            <HallOfFame list={list} viewerId={user?.id} />
          ) : (
            <div className={cn(s.glass, "mx-auto max-w-xl rounded-3xl px-6 py-12 text-center")}>
              <p className="font-display text-2xl">
                <GoldText>اولین قهرمان هنوز معلوم نشده</GoldText>
              </p>
              <p className="mt-3 text-sm text-[#f4efe2]/60">با اعلام نتایج اولین تورنومنت، نام برندگان و گواهی‌هایشان اینجا می‌آید.</p>
            </div>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
