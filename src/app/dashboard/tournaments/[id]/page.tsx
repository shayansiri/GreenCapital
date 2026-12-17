import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Award, CandlestickChart, Crown, Download, Expand, Gift, HeartCrack, Medal, RotateCcw, Trophy, Wallet } from "lucide-react";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { computeStandings, getTournament, myEntry, parseResults, phaseOf, registrationOpen, retryState } from "@/server/services/tournaments";
import { paymentOptions } from "@/server/services/orders";
import { getSiteSettings } from "@/server/services/site-settings";
import { Notice } from "@/components/ui/notice";
import { FormAlert } from "@/components/ui/form-alert";
import { Checklist } from "@/components/tournament/parts";
import { howItWorksItems } from "@/components/tournament/how-it-works";
import { JoinForm, PrizeWalletForm, RetryForm } from "@/components/tournament/join-form";
import { CertificatePublicToggle, IssueCertificateForm } from "@/components/tournament/certificate-forms";
import { certificateSrc } from "@/components/tournament/arena/hall-of-fame";
import { isWinner } from "@/server/services/tournament-certificates";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";
import { JackpotAdminPreview, JackpotSoonPanel } from "@/components/tournament/arena/soon";
import { suggestedHolderName } from "@/server/services/certificates";
import { ArenaBoard, ArenaRules, ArenaTitle, GoldText, Podium, WinPaths } from "@/components/tournament/arena/arena";
import { ArenaHero, arenaChips, countdownFor, podiumPlaces } from "@/components/tournament/arena/hero";
import s from "@/components/tournament/arena/arena.module.css";
import { cn } from "@/lib/cn";
import { faDateTime, faNum, money, sizeLabel } from "@/lib/format";
import { earlyBonusText, ordinalFa, parseRules, publicName } from "@/lib/tournament";
import { PAYOUT_METHODS, payoutMethodInfo } from "@/config/business";

export const metadata: Metadata = { title: "تورنومنت Trade Jackpot" };

export default async function TraderTournamentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ joined?: string; retried?: string; payment?: string; message?: string }>;
}) {
  const user = await requireUser();
  const { comingSoon } = await getJackpotVisibility(db);
  if (comingSoon && user.role !== "admin") return <JackpotSoonPanel />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const t = await getTournament(db, id);
  if (!t || t.status === "draft" || t.status === "cancelled") notFound();
  const now = new Date();
  const phase = phaseOf(t, now);
  const rules = parseRules(t.rules);
  const published = t.status === "published" ? parseResults(t.results) : null;
  const live = published ? null : await computeStandings(db, t);
  const rows = published?.rows ?? live!.rows;
  const pools = published?.pools ?? live!.pools;
  const awards = published?.allocation.awards;
  const mine = await myEntry(db, user.id, id);
  const myRow = rows.find((r) => r.userId === user.id);
  const reg = registrationOpen(t, rows.length, now);
  const settings = await getSiteSettings(db);
  const lastRank = rules.secondarySplits.length + 1;
  const ranked = rows.filter((r) => r.rank !== null).length;

  const board = rows.map((r) => {
    const own = r.userId === user.id;
    return { ...r, name: own ? r.name : publicName(r.name), mine: own, showFlag: own };
  });
  const lost = mine?.entry.status === "active" && mine.account?.status === "failed";
  const retry = mine && lost ? retryState(t, mine.entry, mine.account, now) : null;
  const tradable = mine?.account?.status === "active" && mine.entry.status === "active" && (phase === "upcoming" || phase === "running");
  const cta = tradable
    ? { href: `/trade/${mine!.account!.id}`, label: "ورود به پلتفرم", icon: <CandlestickChart className="size-5" aria-hidden /> }
    : retry?.allowed
      ? { href: "#retry", label: "تلاش مجدد با حساب تازه", icon: <RotateCcw className="size-5" aria-hidden /> }
      : !mine && reg.open
        ? { href: "#join", label: t.entryFeeCents ? `ثبت‌نام در رقابت · ${money(t.entryFeeCents)}` : "ثبت‌نام رایگان در رقابت" }
        : null;
  const ctaNote = lost && !published && phase === "running" ? "حساب تورنومنت شما از دست رفته است." : mine || published ? null : reg.reason;
  const attempts = rules.retries + 1;
  const winner = published && mine ? isWinner(mine.entry) : false;
  const certName = winner && !mine!.entry.certificateNumber ? await suggestedHolderName(db, user.id, user.name) : "";

  return (
    <div className={cn("theme-arena", s.page, "-mx-4 -mt-6 -mb-6 overflow-hidden sm:mx-0 sm:mt-0 sm:mb-0 sm:rounded-[28px]")}>
      {comingSoon ? <JackpotAdminPreview /> : null}
      <ArenaHero
        compact
        top={
          <div className="mb-6 flex w-full max-w-xl flex-col items-center gap-3">
            <Link href="/dashboard/tournaments" className="inline-flex items-center gap-1.5 text-xs text-[#f4efe2]/60 hover:text-[#f0c35a]">
              <ArrowRight className="size-3.5" aria-hidden />
              همه تورنومنت‌ها
            </Link>
            {sp.joined ? (
              <div className="w-full text-start">
                <Notice>ثبت‌نام شما انجام شد و حساب تورنومنت آماده است. {phase === "upcoming" ? `معامله از ${faDateTime(t.startsAt)} ممکن است.` : ""}</Notice>
              </div>
            ) : null}
            {sp.retried && mine?.account?.status === "active" ? (
              <div className="w-full text-start">
                <Notice>
                  حساب تازه <span dir="ltr">#{mine.account.login}</span> با بالانس کامل آماده است (تلاش {faNum(mine.entry.retriesUsed + 1)} از {faNum(attempts)}). موفق باشید!
                </Notice>
              </div>
            ) : null}
            {sp.payment === "failed" ? (
              <div className="w-full text-start">
                <FormAlert error={sp.message || "پرداخت انجام نشد."} />
              </div>
            ) : null}
          </div>
        }
        name={t.name}
        intro={t.description || "یک حساب، یک بالانس، یک میدان. بهترین معامله‌گر جک‌پات را می‌برد و سکو برای قهرمانان بعدی آماده است."}
        countdown={countdownFor(phase, t)}
        serverNow={+now}
        status={published ? `پایان یافته · ${faDateTime(t.endsAt)}` : "مسابقه تمام شد · نتایج به‌زودی اعلام می‌شود"}
        pools={pools}
        lastRank={lastRank}
        published={Boolean(published)}
        cta={cta}
        ctaNote={ctaNote}
        offer={
          !mine && reg.open && rules.earlyBonus.count
            ? { text: earlyBonusText(rules.earlyBonus, sizeLabel)!, left: rules.earlyBonus.count - rows.filter((r) => "bonus" in r && r.bonus).length }
            : null
        }
        chips={arenaChips(t, rules, rows.length)}
      />

      {mine ? (
        <section className="px-4 pt-16 pb-16 sm:pt-20">
          <ArenaTitle eyebrow="YOUR SPOT" title="جایگاه شما" />
          <div className="mx-auto grid max-w-4xl gap-5">
            <div className={cn(s.glassGold, "flex flex-col items-center rounded-3xl px-5 py-8 text-center")}>
              <div className="text-xs font-semibold tracking-[0.3em] text-[#f4efe2]/60">رتبه شما</div>
              <div className="mt-2 font-display text-6xl leading-none sm:text-7xl">
                <GoldText>{myRow?.rank ? ordinalFa(myRow.rank) : "—"}</GoldText>
              </div>
              <div className="mt-2 text-sm text-[#f4efe2]/60">
                از {faNum(ranked)} معامله‌گر
                {rules.retries ? (
                  <>
                    <span aria-hidden className="mx-2 inline-block h-3 w-px bg-[#f4efe2]/30 align-middle" />
                    تلاش {faNum(mine.entry.retriesUsed + 1)} از {faNum(attempts)}
                  </>
                ) : null}
              </div>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <div className={cn(s.glass, "min-w-32 rounded-2xl px-4 py-3")}>
                  <div className="text-[11px] text-[#f4efe2]/55">سود خالص</div>
                  <div
                    className={cn(
                      "num mt-1 font-display text-xl",
                      (myRow?.metrics.profitPct ?? 0) > 0 ? "text-[#8fe3b0]" : (myRow?.metrics.profitPct ?? 0) < 0 ? "text-[#f08a7f]" : "",
                    )}
                    dir="ltr"
                  >
                    {(myRow?.metrics.profitPct ?? 0) > 0 ? "+" : ""}
                    {faNum(myRow?.metrics.profitPct ?? 0, 2)}٪
                  </div>
                </div>
                <div className={cn(s.glass, "min-w-32 rounded-2xl px-4 py-3")}>
                  <div className="text-[11px] text-[#f4efe2]/55">شماره حساب</div>
                  <div className="ltr mt-1 font-mono text-lg font-semibold">#{mine.account?.login}</div>
                </div>
                <div className={cn(s.glass, "min-w-32 rounded-2xl px-4 py-3")}>
                  <div className="text-[11px] text-[#f4efe2]/55">معاملات</div>
                  <div className="num mt-1 font-display text-xl">{faNum(myRow?.metrics.trades ?? 0)}</div>
                </div>
              </div>
              {mine.entry.bonusOrderId ? (
                <div className="mt-6 flex flex-col items-center gap-1 rounded-2xl bg-[#d6ab52]/12 px-6 py-4 ring-1 ring-[#d6ab52]/35">
                  <Gift className="size-6 text-[#f0c35a]" aria-hidden />
                  <div className="font-semibold">هدیه ثبت‌نام زودهنگام</div>
                  <div className="text-sm text-[#f4efe2]/75">
                    یک حساب چالش دو مرحله‌ای{rules.earlyBonus.accountSize ? ` ${sizeLabel(rules.earlyBonus.accountSize)}ی` : ""} رایگان گرفتید.
                  </div>
                  <Link href="/dashboard" className="mt-1 text-sm font-semibold text-[#f0c35a] hover:underline">
                    مشاهده در داشبورد
                  </Link>
                </div>
              ) : null}
              {lost ? (
                <div id="retry" className="mt-6 flex w-full max-w-md scroll-mt-24 flex-col items-center gap-2 rounded-2xl bg-[#f08a7f]/10 px-5 py-5 ring-1 ring-[#f08a7f]/30">
                  <HeartCrack className="size-6 text-[#f08a7f]" aria-hidden />
                  <div className="font-semibold">حساب تورنومنت شما از دست رفت</div>
                  {mine.account?.statusNote ? <p className="text-sm leading-7 text-[#f4efe2]/75">{mine.account.statusNote}</p> : null}
                  {retry?.allowed ? (
                    <>
                      <p className="text-sm leading-7 text-[#f4efe2]/75">
                        هنوز در رقابتید: با یک حساب تازه و بالانس کامل دوباره شروع کنید؛ فقط آخرین حساب شما در رتبه‌بندی حساب می‌شود.
                      </p>
                      <div className="mt-2 flex w-full justify-center">
                        <RetryForm tournamentId={id} left={retry.left} />
                      </div>
                    </>
                  ) : (
                    <p className="text-sm leading-7 text-[#f4efe2]/60">{retry?.reason}</p>
                  )}
                </div>
              ) : null}
              {mine.entry.status === "disqualified" ? (
                <p className="mt-6 max-w-md rounded-2xl bg-[#f08a7f]/10 px-4 py-3 text-sm leading-7 text-[#f08a7f]">
                  رد صلاحیت{mine.entry.disqualifiedReason ? `: ${mine.entry.disqualifiedReason}` : ""}
                </p>
              ) : null}
              {published && (mine.entry.prizeCents || mine.entry.perk) ? (
                <div className="mt-6 flex flex-col items-center gap-1 rounded-2xl bg-[#8fe3b0]/10 px-6 py-4">
                  <Trophy className="size-6 text-[#f0c35a]" aria-hidden />
                  {mine.entry.prizeCents ? (
                    <div className="font-display text-2xl">
                      <GoldText>{money(mine.entry.prizeCents)}</GoldText>
                    </div>
                  ) : null}
                  {mine.entry.perk ? <div className="text-sm text-[#f4efe2]/80">+ {mine.entry.perk}</div> : null}
                  {mine.entry.prizeCents ? (
                    <div className="text-xs text-[#f4efe2]/60">{mine.entry.payoutStatus === "paid" ? "پرداخت شد." : "در انتظار پرداخت با تتر."}</div>
                  ) : null}
                </div>
              ) : null}
            </div>
            {myRow ? (
              <div className="grid gap-5 md:grid-cols-2">
                <Checklist title="شروط جک‌پات" metrics={myRow.metrics} criteria={rules.jackpot} icon={<Crown className="size-4 text-gold" aria-hidden />} />
                <Checklist title="شروط رتبه‌های بعدی" metrics={myRow.metrics} criteria={rules.secondary} icon={<Medal className="size-4 text-brand" aria-hidden />} />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {!mine && reg.open ? (
        <section id="join" className="scroll-mt-20 px-4 pt-16 pb-16 sm:pt-20">
          <ArenaTitle
            eyebrow="ENTER THE ARENA"
            title="ورود به میدان"
            sub={`${t.entryFeeCents ? `ورودی ${money(t.entryFeeCents)}` : "ثبت‌نام رایگان است"}${t.maxEntries ? ` · ${faNum(Math.max(0, t.maxEntries - rows.length))} جای خالی` : ""}`}
          />
          <div className={cn(s.glassGold, "mx-auto max-w-md rounded-3xl p-6 sm:p-8")}>
            <JoinForm
              tournamentId={id}
              feeLabel={money(t.entryFeeCents)}
              free={t.entryFeeCents === 0}
              methods={paymentOptions(settings)}
              tomanPerUsd={settings.payments.tomanPerUsd || null}
              feeCents={t.entryFeeCents}
            />
          </div>
        </section>
      ) : null}

      {winner && mine ? (
        <section className="px-4 pb-16">
          <ArenaTitle eyebrow="CERTIFICATE" title="گواهی برنده شدن شما" />
          <div className={cn(s.glassGold, "mx-auto flex max-w-3xl flex-col items-center rounded-3xl p-5 text-center sm:p-8")}>
            {mine.entry.certificateNumber ? (
              <>
                <a
                  href={certificateSrc(mine.entry.id, mine.entry.certificateVersion)}
                  target="_blank"
                  rel="noopener"
                  className="block w-full overflow-hidden rounded-2xl ring-1 ring-[#d6ab52]/40 shadow-[0_30px_80px_-40px_rgb(240_195_90/0.6)]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={certificateSrc(mine.entry.id, mine.entry.certificateVersion)}
                    alt={`گواهی برنده ${t.name} به نام ${mine.entry.certificateName}`}
                    width={1600}
                    height={1131}
                    className="h-auto w-full"
                  />
                </a>
                <p className="mt-4 text-xs text-[#f4efe2]/60">
                  به نام <span dir="ltr" className="font-semibold text-[#f4efe2]">{mine.entry.certificateName}</span>
                  <span aria-hidden className="mx-2 inline-block h-3 w-px bg-[#f4efe2]/30 align-middle" />
                  شماره <span dir="ltr" className="font-mono">{mine.entry.certificateNumber}</span>
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-3">
                  <a
                    href={certificateSrc(mine.entry.id, mine.entry.certificateVersion, { download: true })}
                    className="inline-flex h-11 items-center gap-2 rounded-xl bg-[linear-gradient(180deg,#ffe58a,#d39a16)] px-5 text-sm font-bold text-[#2a1c02] hover:brightness-105"
                  >
                    <Download className="size-4" aria-hidden />
                    دانلود گواهی (کیفیت چاپ)
                  </a>
                  <a
                    href={certificateSrc(mine.entry.id, mine.entry.certificateVersion)}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex h-11 items-center gap-2 rounded-xl bg-white/[0.07] px-5 text-sm font-semibold ring-1 ring-white/15 hover:bg-white/[0.12]"
                  >
                    <Expand className="size-4" aria-hidden />
                    نمایش بزرگ
                  </a>
                </div>
                <div className="mt-4">
                  <CertificatePublicToggle entryId={mine.entry.id} tournamentId={id} isPublic={mine.entry.certificatePublic} />
                  <p className="mt-1 text-[11px] text-[#f4efe2]/50">
                    {mine.entry.certificatePublic ? "گواهی شما در تالار افتخارات نمایش داده می‌شود." : "گواهی شما فقط برای خودتان نمایش داده می‌شود."}
                  </p>
                </div>
              </>
            ) : (
              <>
                <Award className="size-9 text-[#f0c35a]" aria-hidden />
                <h3 className="mt-3 font-display text-2xl">
                  <GoldText>تبریک! شما برنده این دوره شدید</GoldText>
                </h3>
                <p className="mt-2 max-w-lg text-sm leading-7 text-[#f4efe2]/70">
                  نام خود را به انگلیسی بنویسید تا گواهی برنده شدنتان با رتبه، جایزه و شماره اختصاصی صادر شود و آن را با کیفیت چاپ دانلود کنید.
                </p>
                <div className="mt-6 w-full max-w-md">
                  <IssueCertificateForm entryId={mine.entry.id} tournamentId={id} suggestedName={certName} />
                </div>
              </>
            )}
          </div>
        </section>
      ) : null}

      {published && mine?.entry.payoutStatus === "pending" ? (
        <section className="px-4 pb-16">
          <div className={cn(s.glass, "mx-auto max-w-md rounded-3xl p-6 sm:p-8")}>
            <div className="mb-5 flex flex-col items-center text-center">
              <Wallet className="size-6 text-[#f0c35a]" aria-hidden />
              <h2 className="mt-2 font-display text-xl">کیف پول دریافت جایزه</h2>
              <p className="mt-2 text-sm leading-7 text-[#f4efe2]/65">
                {mine.entry.payoutAddress
                  ? `ثبت شده: ${payoutMethodInfo(mine.entry.payoutMethod)?.label ?? ""}. تا پرداخت می‌توانید آن را تغییر دهید.`
                  : "جایزه با تتر پرداخت می‌شود؛ آدرس کیف پول خود را ثبت کنید."}
              </p>
            </div>
            <PrizeWalletForm
              entryId={mine.entry.id}
              tournamentId={id}
              methods={PAYOUT_METHODS.map(({ id: mid, label, addressLabel, placeholder }) => ({ id: mid, label, addressLabel, placeholder }))}
              current={{ method: mine.entry.payoutMethod, address: mine.entry.payoutAddress }}
            />
          </div>
        </section>
      ) : null}

      <section className={cn("px-4 pb-16", !mine && !reg.open && "pt-16 sm:pt-20")}>
        <ArenaTitle
          eyebrow="PODIUM"
          title={published ? "قهرمانان این دوره" : "سکوی قهرمانی"}
          sub={published ? undefined : "جایگاه‌ها و جوایز اگر مسابقه همین حالا تمام شود. هر جایزه فقط با احراز شروط همان جایگاه پرداخت می‌شود."}
        />
        <Podium places={podiumPlaces(pools, rules, board, awards)} final={Boolean(published)} />
      </section>

      <section className="px-4 pb-16">
        <ArenaTitle
          eyebrow="LEADERBOARD"
          title={published ? "جدول نهایی" : "جدول زنده رقابت"}
          sub={published ? undefined : `${faNum(ranked)} معامله‌گر در میدان · سود معاملات باز با اکوییتی لحظه‌ای حساب می‌شود`}
        />
        <ArenaBoard rows={board} awards={awards} />
      </section>

      <section className="px-4 pb-16">
        <ArenaTitle eyebrow="TWO WAYS TO WIN" title="دو مسیر برای بردن" sub="این شروط در ابتدای مسابقه اعلام شده‌اند و تا پایان تغییر نمی‌کنند." />
        <WinPaths jackpot={rules.jackpot} secondary={rules.secondary} lastRank={lastRank} />
      </section>

      <section className="px-4 pb-20">
        <ArenaTitle eyebrow="RULES" title="قوانین میدان" />
        <ArenaRules items={howItWorksItems(t, rules)} />
      </section>
    </div>
  );
}
