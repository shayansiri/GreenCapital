import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, CircleCheck, Crown } from "lucide-react";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { listTournaments, myTournamentIds, phaseOf } from "@/server/services/tournaments";
import { hallOfFame } from "@/server/services/tournament-certificates";
import { HallOfFame } from "@/components/tournament/arena/hall-of-fame";
import { JackpotAdminPreview, JackpotSoonPanel } from "@/components/tournament/arena/soon";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";
import { PhaseBadge } from "@/components/tournament/phase-badge";
import { ArenaTitle, ArenaTrophy, ctaClass, GoldText, StageLights } from "@/components/tournament/arena/arena";
import { Countdown } from "@/components/tournament/arena/countdown";
import { countdownFor } from "@/components/tournament/arena/hero";
import s from "@/components/tournament/arena/arena.module.css";
import { cn } from "@/lib/cn";
import { faDateTime, faNum, money, sizeLabel } from "@/lib/format";
import { poolsOf } from "@/lib/tournament";

export const metadata: Metadata = { title: "تورنومنت Trade Jackpot" };

export default async function TraderTournamentsPage() {
  const user = await requireUser();
  const { comingSoon } = await getJackpotVisibility(db);
  if (comingSoon && user.role !== "admin") return <JackpotSoonPanel />;
  const [list, mine, hall] = await Promise.all([listTournaments(db, { visibleOnly: true }), myTournamentIds(db, user.id), hallOfFame(db, { limit: 3 })]);
  const now = new Date();
  return (
    <div className={cn("theme-arena", s.page, "-mx-4 -mt-6 -mb-6 overflow-hidden sm:mx-0 sm:mt-0 sm:mb-0 sm:rounded-[28px]")}>
      {comingSoon ? <JackpotAdminPreview /> : null}
      <section className={cn(s.stage, "px-4 pt-10 pb-14 text-center sm:pt-12")}>
        <StageLights />
        <div className="mx-auto flex max-w-2xl flex-col items-center">
          <div className={cn(s.glass, "inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-semibold tracking-[0.35em] text-[#f0c35a]")}>
            <Crown className="size-3.5" aria-hidden />
            TRADE JACKPOT
            <Crown className="size-3.5" aria-hidden />
          </div>
          <ArenaTrophy className="mt-6 w-28 sm:w-36" />
          <h1 className="mt-6 font-display text-3xl sm:text-5xl">
            <GoldText>میدان‌های رقابت</GoldText>
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-8 text-[#f4efe2]/70">
            با حساب جداگانه و بالانس یکسان با بقیه رقابت کنید. نفر اول با احراز شروط جک‌پات، کل جک‌پات را می‌برد و رتبه‌های بعدی با شروط خودشان استخر جانبی را تقسیم می‌کنند.
          </p>
        </div>
      </section>

      <section className="px-4 pt-14 pb-20">
        {list.length === 0 ? (
          <div className={cn(s.glass, "mx-auto max-w-xl rounded-3xl px-6 py-12 text-center")}>
            <p className="font-display text-2xl">
              <GoldText>میدان به‌زودی باز می‌شود</GoldText>
            </p>
            <p className="mt-3 text-sm text-[#f4efe2]/60">به‌محض باز شدن ثبت‌نام تورنومنت بعدی، اینجا نمایش داده می‌شود.</p>
          </div>
        ) : (
          <>
            <ArenaTitle eyebrow="TOURNAMENTS" title="تورنومنت‌ها" />
            <ul className="mx-auto flex max-w-5xl flex-wrap justify-center gap-5">
              {list.map((t) => {
                const phase = phaseOf(t, now);
                const countdown = countdownFor(phase, t);
                const joined = mine.has(t.id);
                const pools = poolsOf(t, t.entries * t.entryFeeCents);
                const open = phase === "upcoming" || phase === "running";
                return (
                  <li
                    key={t.id}
                    className={cn(open ? s.glassGold : s.glass, "flex w-full flex-col items-center rounded-3xl px-5 py-8 text-center md:w-[calc(50%-0.625rem)] md:max-w-xl")}
                  >
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <PhaseBadge phase={phase} />
                      {joined ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#8fe3b0]/15 px-2.5 py-0.5 text-xs font-semibold text-[#8fe3b0]">
                          <CircleCheck className="size-3.5" aria-hidden />
                          ثبت‌نام کرده‌اید
                        </span>
                      ) : null}
                    </div>
                    <h2 className="mt-4 font-display text-2xl">{t.name}</h2>
                    <p className="mt-1 text-xs text-[#f4efe2]/55">
                      {faDateTime(t.startsAt)} تا {faDateTime(t.endsAt)}
                    </p>

                    <div className="mt-6 text-[11px] font-semibold tracking-[0.3em] text-[#f4efe2]/55">جک‌پات</div>
                    <div className="mt-1 font-display text-5xl leading-none" dir="ltr">
                      <GoldText>${faNum(pools.jackpotCents / 100)}</GoldText>
                    </div>
                    <div className="mt-2 text-xs text-[#f4efe2]/60">+ استخر جانبی {money(pools.secondaryCents)}</div>

                    {countdown ? (
                      <div className="mt-6 flex flex-col items-center gap-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#f4efe2]/80">
                          <span className={cn("size-1.5 rounded-full", countdown.live ? "animate-pulse bg-[#8fe3b0]" : "bg-[#f0c35a]")} aria-hidden />
                          {countdown.label}
                        </div>
                        <Countdown target={countdown.target} serverNow={+now} size="sm" />
                      </div>
                    ) : null}

                    <div className="mt-6 text-xs leading-6 text-[#f4efe2]/65">
                      حساب {sizeLabel(t.startingBalance)} · ورودی {t.entryFeeCents ? money(t.entryFeeCents) : "رایگان"} · {faNum(t.entries)} نفر
                    </div>

                    <Link href={`/dashboard/tournaments/${t.id}`} className={cn(ctaClass, "mt-6 h-12 px-6 text-sm")}>
                      {joined ? "جایگاه من" : open ? "ورود به میدان" : "نتایج و جدول"}
                      <ArrowLeft className="size-4" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {hall.length ? (
        <section className="px-4 pb-20">
          <ArenaTitle eyebrow="HALL OF FAME" title="تالار افتخارات" sub="برندگان دوره‌های گذشته و گواهی برنده شدنشان." />
          <HallOfFame list={hall} viewerId={user.id} moreHref="/tournaments/winners" />
        </section>
      ) : null}
    </div>
  );
}
