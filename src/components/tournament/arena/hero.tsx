import Link from "next/link";
import { ArrowLeft, Crown, Gift, Trophy } from "lucide-react";
import { cn } from "@/lib/cn";
import { faDateTime, faNum, money, sizeLabel } from "@/lib/format";
import { splitPool, type Award, type Pools, type TournamentRules } from "@/lib/tournament";
import type { Tournament } from "@/server/db/schema";
import type { TournamentPhase } from "@/server/services/tournaments";
import { ArenaTrophy, ctaClass, GlassChip, GoldText, StageLights, type Place } from "./arena";
import { Countdown } from "./countdown";
import s from "./arena.module.css";

export type CountdownSpec = { label: string; target: number; live: boolean; note: string };

export function countdownFor(phase: TournamentPhase, t: Pick<Tournament, "startsAt" | "endsAt">): CountdownSpec | null {
  if (phase === "upcoming") return { label: "تا شروع مسابقه", target: +t.startsAt, live: false, note: `شروع: ${faDateTime(t.startsAt)} (به وقت تهران)` };
  if (phase === "running") return { label: "تا پایان مسابقه", target: +t.endsAt, live: true, note: `پایان: ${faDateTime(t.endsAt)} (به وقت تهران)` };
  return null;
}

export function arenaChips(
  t: Pick<Tournament, "startingBalance" | "entryFeeCents" | "leverage" | "maxEntries">,
  rules: TournamentRules,
  entries: number,
): { label: string; value: React.ReactNode }[] {
  const { dailyPct, totalPct } = rules.lossLimits;
  const limits = [dailyPct !== null ? `${faNum(dailyPct, 2)}٪ روزانه` : null, totalPct !== null ? `${faNum(totalPct, 2)}٪ کل` : null].filter(Boolean);
  return [
    { label: "بالانس هر حساب", value: sizeLabel(t.startingBalance) },
    { label: "ورودی", value: t.entryFeeCents ? money(t.entryFeeCents) : "رایگان" },
    { label: "اهرم", value: <span dir="ltr">{t.leverage}</span> },
    { label: "شرکت‌کننده", value: `${faNum(entries)}${t.maxEntries ? ` / ${faNum(t.maxEntries)}` : ""}` },
    ...(limits.length ? [{ label: "حد ضرر", value: limits.join("، ") }] : []),
    ...(rules.retries ? [{ label: "تلاش مجدد", value: `${faNum(rules.retries)} بار` }] : []),
  ];
}

export function podiumPlaces(
  pools: Pools,
  rules: TournamentRules,
  rows: { rank: number | null; name: string }[],
  awards: Award[] | undefined,
): Place[] {
  const holder = (rank: number) => rows.find((x) => x.rank === rank)?.name ?? null;
  return [
    { rank: 1, cents: pools.jackpotCents, perk: null as string | null },
    ...splitPool(pools.secondaryCents, rules.secondarySplits).map((cents, i) => ({ rank: i + 2, cents, perk: rules.perks[i]?.trim() || null })),
  ].map((p) => {
    const w = awards?.find((a) => a.rank === p.rank);
    if (!w) return { ...p, holder: holder(p.rank) };
    return { ...p, holder: holder(p.rank), cents: w.prizeCents || w.shareCents, perk: w.perk ?? (w.qualified ? p.perk : null), qualified: w.qualified };
  });
}

export function ArenaHero({
  top,
  name,
  intro,
  countdown,
  serverNow,
  status,
  pools,
  lastRank,
  published,
  cta,
  ctaNote,
  chips,
  compact,
  offer,
}: {
  top?: React.ReactNode;
  name: string;
  intro: string;
  countdown: CountdownSpec | null;
  serverNow: number;
  status: string;
  pools: Pools;
  lastRank: number;
  published: boolean;
  cta: { href: string; label: string; icon?: React.ReactNode } | null;
  ctaNote?: string | null;
  chips: { label: string; value: React.ReactNode }[];
  compact?: boolean;
  offer?: { text: string; left: number } | null;
}) {
  return (
    <section className={cn(s.stage, compact ? "px-4 pt-8 pb-14 sm:pt-10 sm:pb-16" : "px-4 pt-14 pb-24 sm:pt-20 sm:pb-32")}>
      <StageLights />
      <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
        {top}
        <div className={cn(s.glass, "inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-semibold tracking-[0.35em] text-[#f0c35a]")}>
          <Crown className="size-3.5" aria-hidden />
          TRADE JACKPOT
          <Crown className="size-3.5" aria-hidden />
        </div>

        <ArenaTrophy className={cn(compact ? "mt-6 w-28 sm:w-36" : "mt-8 w-36 sm:w-52")} />

        <h1 className={cn("font-display leading-tight", compact ? "mt-6 text-3xl sm:text-5xl" : "mt-8 text-4xl sm:text-6xl")}>{name}</h1>
        <p className="mt-4 max-w-xl text-sm leading-8 whitespace-pre-line text-[#f4efe2]/70 sm:text-base">{intro}</p>

        {countdown ? (
          <div className={cn("flex flex-col items-center gap-4", compact ? "mt-8" : "mt-10")}>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#f4efe2]/85">
              <span className={cn("size-2 rounded-full", countdown.live ? "animate-pulse bg-[#8fe3b0]" : "bg-[#f0c35a]")} aria-hidden />
              {countdown.label}
            </div>
            <Countdown target={countdown.target} serverNow={serverNow} />
            <div className="text-xs text-[#f4efe2]/50">{countdown.note}</div>
          </div>
        ) : (
          <div className={cn(s.glass, compact ? "mt-8" : "mt-10", "rounded-2xl px-6 py-4 text-sm text-[#f4efe2]/80")}>{status}</div>
        )}

        <div className={cn("flex flex-col items-center", compact ? "mt-10" : "mt-12")}>
          <div className="text-xs font-semibold tracking-[0.3em] text-[#f4efe2]/60">{published ? "جک‌پات این دوره" : "جک‌پات"}</div>
          <div className={cn("mt-2 font-display leading-none", compact ? "text-5xl sm:text-7xl" : "text-6xl sm:text-8xl")} dir="ltr">
            <GoldText>${faNum(pools.jackpotCents / 100)}</GoldText>
          </div>
          <div className="mt-3 text-sm text-[#f4efe2]/65">
            + استخر جانبی <span className="num font-semibold text-[#f4efe2]">{money(pools.secondaryCents)}</span> برای نفرات دوم تا {faNum(lastRank)}
          </div>
        </div>

        {cta ? (
          <Link href={cta.href} className={cn(ctaClass, compact ? "mt-8" : "mt-10")}>
            {cta.icon ?? <Trophy className="size-5" aria-hidden />}
            {cta.label}
            <ArrowLeft className="size-5" aria-hidden />
          </Link>
        ) : ctaNote ? (
          <p className={cn(compact ? "mt-8" : "mt-10", "text-sm text-[#f4efe2]/60")}>{ctaNote}</p>
        ) : null}

        {offer && offer.left > 0 ? (
          <div className={cn(s.glassGold, compact ? "mt-8" : "mt-10", "inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl px-5 py-3 text-sm")}>
            <Gift className="size-4 text-[#f0c35a]" aria-hidden />
            <span className="font-semibold text-[#f4efe2]">{offer.text}</span>
            <span aria-hidden className="mx-1 h-4 w-px bg-[#d6ab52]/50" />
            <span className="num text-[#f0c35a]">{faNum(offer.left)} جای باقی‌مانده</span>
          </div>
        ) : null}

        <div className={cn("flex flex-wrap justify-center gap-3", compact ? "mt-8" : "mt-10")}>
          {chips.map((c) => (
            <GlassChip key={c.label} label={c.label} value={c.value} />
          ))}
        </div>
      </div>
    </section>
  );
}
