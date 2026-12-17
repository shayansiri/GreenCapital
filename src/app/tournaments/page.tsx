import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Crown } from "lucide-react";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { computeStandings, listTournaments, myTournamentIds, parseResults, phaseOf, registrationOpen } from "@/server/services/tournaments";
import { hallOfFame } from "@/server/services/tournament-certificates";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { howItWorksItems } from "@/components/tournament/how-it-works";
import { Countdown } from "@/components/tournament/arena/countdown";
import { ArenaBoard, ArenaRules, ArenaTitle, ArenaTrophy, ctaClass, GoldText, Podium, StageLights, WinPaths } from "@/components/tournament/arena/arena";
import { ArenaHero, arenaChips, countdownFor, podiumPlaces } from "@/components/tournament/arena/hero";
import { HallOfFame } from "@/components/tournament/arena/hall-of-fame";
import { JackpotAdminPreview, JackpotSoonPage } from "@/components/tournament/arena/soon";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";
import s from "@/components/tournament/arena/arena.module.css";
import { cn } from "@/lib/cn";
import { faDateTime, faNum, sizeLabel } from "@/lib/format";
import { earlyBonusText, parseRules, publicName } from "@/lib/tournament";

export const metadata: Metadata = {
  title: "تورنومنت Trade Jackpot",
  description: "تورنومنت معاملاتی Trade Jackpot گرین کپیتال: جک‌پات برای نفر اول با شروط سخت‌گیرانه و جوایز نقدی برای رتبه‌های بعدی.",
};

export default async function PublicTournamentsPage() {
  const [user, { comingSoon }] = await Promise.all([getCurrentUser(), getJackpotVisibility(db)]);
  if (comingSoon && user?.role !== "admin") return <JackpotSoonPage user={user} />;
  const preview = comingSoon ? <JackpotAdminPreview /> : null;
  const [list, hall] = await Promise.all([listTournaments(db, { visibleOnly: true }), hallOfFame(db, { limit: 3 })]);
  const fame = hall.length ? (
    <section className="px-4 pb-20 sm:pb-24">
      <ArenaTitle eyebrow="HALL OF FAME" title="تالار افتخارات" sub="برندگان دوره‌های گذشته و گواهی برنده شدنشان." />
      <HallOfFame list={hall} viewerId={user?.id} moreHref="/tournaments/winners" />
    </section>
  ) : null;
  const now = new Date();
  const current = list.find((t) => t.status === "open") ?? list.find((t) => t.status === "published") ?? null;

  if (!current) {
    return (
      <>
        <SiteHeader user={user} />
        <main className={s.page}>
          {preview}
          <section className={cn(s.stage, "flex min-h-[80svh] flex-col items-center justify-center px-4 py-20 text-center")}>
            <StageLights />
            <ArenaTrophy className="w-40 sm:w-52" />
            <div className="mt-8 text-[11px] font-semibold tracking-[0.4em] text-[#d6ab52]">TRADE JACKPOT</div>
            <h1 className="mt-3 font-display text-4xl sm:text-6xl">
              <GoldText>میدان به‌زودی باز می‌شود</GoldText>
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-8 text-[#f4efe2]/70">تورنومنت بعدی به‌زودی اعلام می‌شود. با یک حساب در سایت، اولین نفری باشید که خبردار می‌شود.</p>
            <Link href={user ? "/dashboard/tournaments" : "/register"} className={cn(ctaClass, "mt-8")}>
              {user ? "تورنومنت‌های من" : "ساخت حساب کاربری"}
              <ArrowLeft className="size-5" aria-hidden />
            </Link>
          </section>
          {fame ? <div className="pt-16">{fame}</div> : null}
        </main>
        <SiteFooter />
      </>
    );
  }

  const phase = phaseOf(current, now);
  const rules = parseRules(current.rules);
  const published = current.status === "published" ? parseResults(current.results) : null;
  const live = published ? null : await computeStandings(db, current);
  const rows = published?.rows ?? live!.rows;
  const pools = published?.pools ?? live!.pools;
  const awards = published?.allocation.awards;
  const ranked = rows.filter((r) => r.rank !== null);
  const reg = registrationOpen(current, rows.length, now);
  const joined = user ? (await myTournamentIds(db, user.id)).has(current.id) : false;
  const lastRank = rules.secondarySplits.length + 1;
  const named = rows.map((r) => ({ ...r, name: publicName(r.name) }));
  const countdown = countdownFor(phase, current);
  const cta = joined
    ? { href: `/dashboard/tournaments/${current.id}`, label: "حساب تورنومنت من" }
    : reg.open
      ? { href: user ? `/dashboard/tournaments/${current.id}` : "/register", label: user ? "همین حالا وارد رقابت شو" : "ثبت‌نام و ورود به رقابت" }
      : null;

  return (
    <>
      <SiteHeader user={user} />
      <main className={s.page}>
          {preview}
        <ArenaHero
          name={current.name}
          intro={
            published
              ? "قهرمانان این دوره مشخص شدند. دوره بعد، نوبت شماست."
              : "یک حساب، یک بالانس، یک میدان. بهترین معامله‌گر جک‌پات را می‌برد و سکو برای قهرمانان بعدی آماده است."
          }
          countdown={countdown}
          serverNow={+now}
          status={published ? `پایان یافته · ${faDateTime(current.endsAt)}` : "مسابقه تمام شد · نتایج به‌زودی اعلام می‌شود"}
          pools={pools}
          lastRank={lastRank}
          published={Boolean(published)}
          cta={cta}
          ctaNote={published ? null : reg.reason}
          offer={
            reg.open && rules.earlyBonus.count
              ? { text: earlyBonusText(rules.earlyBonus, sizeLabel)!, left: rules.earlyBonus.count - rows.filter((r) => "bonus" in r && r.bonus).length }
              : null
          }
          chips={arenaChips(current, rules, rows.length)}
        />

        <section className="px-4 py-20 sm:py-24">
          <ArenaTitle
            eyebrow="PODIUM"
            title={published ? "قهرمانان این دوره" : "سکوی قهرمانی"}
            sub={published ? undefined : "جایگاه‌ها و جوایز اگر مسابقه همین حالا تمام شود. هر جایزه فقط با احراز شروط همان جایگاه پرداخت می‌شود."}
          />
          <Podium places={podiumPlaces(pools, rules, named, awards)} final={Boolean(published)} />
        </section>

        <section className="px-4 pb-20 sm:pb-24">
          <ArenaTitle
            eyebrow="LEADERBOARD"
            title={published ? "جدول نهایی" : "جدول زنده رقابت"}
            sub={published ? undefined : `${faNum(ranked.length)} معامله‌گر در میدان · سود معاملات باز با اکوییتی لحظه‌ای حساب می‌شود`}
          />
          <ArenaBoard rows={named.slice(0, 20)} awards={awards} />
        </section>

        {fame}

        <section className="px-4 pb-20 sm:pb-24">
          <ArenaTitle eyebrow="TWO WAYS TO WIN" title="دو مسیر برای بردن" sub="این شروط در ابتدای مسابقه اعلام شده‌اند و تا پایان تغییر نمی‌کنند." />
          <WinPaths jackpot={rules.jackpot} secondary={rules.secondary} lastRank={lastRank} />
        </section>

        <section className="px-4 pb-20 sm:pb-24">
          <ArenaTitle eyebrow="RULES" title="قوانین میدان" />
          <ArenaRules items={howItWorksItems(current, rules)} />
        </section>

        {cta && !published ? (
          <section className={cn(s.stage, "px-4 py-20 text-center sm:py-24")}>
            <StageLights confetti={false} />
            <div className="mx-auto flex max-w-2xl flex-col items-center">
              <Crown className={cn(s.crownFloat, "size-10 text-[#f0c35a]")} aria-hidden />
              <h2 className="mt-4 font-display text-3xl sm:text-5xl">
                <GoldText>جایگاه اول منتظر توست</GoldText>
              </h2>
              <p className="mt-4 text-sm leading-8 text-[#f4efe2]/70">با همان بالانس بقیه شروع کن؛ فقط مهارتت تعیین می‌کند اسم چه کسی بالای جدول بنشیند.</p>
              {countdown ? (
                <div className="mt-8">
                  <Countdown target={countdown.target} serverNow={+now} size="sm" />
                </div>
              ) : null}
              <Link href={cta.href} className={cn(ctaClass, "mt-8")}>
                {cta.label}
                <ArrowLeft className="size-5" aria-hidden />
              </Link>
            </div>
          </section>
        ) : null}
      </main>
      <SiteFooter />
    </>
  );
}
