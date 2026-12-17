import Image from "next/image";
import { Crown, Gift, Medal, Sparkles, Trophy } from "lucide-react";
import trophyArt from "@/assets/landing/trophy-arena.webp";
import { cn } from "@/lib/cn";
import { faNum, money, pct } from "@/lib/format";
import { criteriaRows, ordinalFa, type Award, type Criteria, type Metrics } from "@/lib/tournament";
import s from "./arena.module.css";


function seq(n: number, seed: number) {
  let x = seed;
  return Array.from({ length: n }, () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  });
}

const CONFETTI = ["#f0c35a", "#8fe3b0", "#fff1c7", "#d6ab52", "#3aae70"];

export function StageLights({ confetti = true }: { confetti?: boolean }) {
  const r = seq(64, 7);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <div className={s.beam} />
      <div className={cn(s.beam, s.beamAlt)} />
      <div className={s.floor} />
      {Array.from({ length: 22 }, (_, i) => {
        const size = 2 + r[i] * 5;
        return (
          <span
            key={`s${i}`}
            className={s.spark}
            style={
              {
                top: `${4 + r[i + 22] * 70}%`,
                left: `${r[i + 40] * 100}%`,
                width: size,
                height: size,
                "--d": `${2.2 + r[i] * 3}s`,
                "--delay": `${-r[i + 10] * 4}s`,
              } as React.CSSProperties
            }
          />
        );
      })}
      {confetti
        ? Array.from({ length: 16 }, (_, i) => (
            <span
              key={`c${i}`}
              className={s.confetti}
              style={
                {
                  left: `${(i * 6.3 + r[i] * 8) % 100}%`,
                  background: CONFETTI[i % CONFETTI.length],
                  "--d": `${11 + r[i + 5] * 9}s`,
                  "--delay": `${-r[i + 30] * 20}s`,
                  "--drift": `${(r[i + 18] - 0.5) * 160}px`,
                } as React.CSSProperties
              }
            />
          ))
        : null}
    </div>
  );
}

export function ArenaTrophy({ className }: { className?: string }) {
  return (
    <div className={cn("relative mx-auto aspect-square", className)}>
      <div className={s.halo} />
      <div className={s.ring} />
      <div className={cn(s.ring, s.ringSlow)} />
      <Image src={trophyArt} alt="" priority sizes="(min-width: 640px) 220px, 160px" className={cn(s.trophy, "relative h-full w-full object-contain")} />
    </div>
  );
}

export function GoldText({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn(s.gold, className)}>{children}</span>;
}

export function ArenaTitle({ eyebrow, title, sub }: { eyebrow: string; title: string; sub?: string }) {
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center">
      <div className="mb-3 flex items-center justify-center gap-3 text-[11px] font-semibold tracking-[0.35em] text-[#d6ab52] uppercase">
        <span aria-hidden className="h-px w-10 bg-gradient-to-l from-[#d6ab52] to-transparent" />
        {eyebrow}
        <span aria-hidden className="h-px w-10 bg-gradient-to-r from-[#d6ab52] to-transparent" />
      </div>
      <h2 className="font-display text-3xl leading-tight sm:text-4xl">{title}</h2>
      {sub ? <p className="mt-3 text-sm leading-7 text-[#f4efe2]/65">{sub}</p> : null}
    </div>
  );
}

export function GlassChip({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className={cn(s.glass, "min-w-28 rounded-2xl px-4 py-3 text-center")}>
      <div className="text-[11px] text-[#f4efe2]/55">{label}</div>
      <div className="num mt-1 font-display text-lg text-[#f4efe2]">{value}</div>
    </div>
  );
}

export const ctaClass = cn(s.cta, "inline-flex h-14 items-center justify-center gap-2 rounded-2xl px-8 text-base font-bold");


export type Place = {
  rank: number;
  cents: number;
  perk: string | null;
  holder: string | null;
  qualified?: boolean;
  passed?: boolean;
};

const PILLAR = {
  1: { cls: s.pillarGold, h: "h-40 sm:h-56", icon: Crown, tone: "text-[#2a1c03]" },
  2: { cls: s.pillarSilver, h: "h-28 sm:h-40", icon: Medal, tone: "text-[#18201d]" },
  3: { cls: s.pillarBronze, h: "h-20 sm:h-28", icon: Medal, tone: "text-[#2a160a]" },
} as const;

function PodiumPlace({ p, final }: { p: Place; final: boolean }) {
  const style = PILLAR[p.rank as 1 | 2 | 3];
  const Icon = style.icon;
  const first = p.rank === 1;
  return (
    <div className={cn("flex min-w-0 flex-1 flex-col items-center", first ? "max-w-[15rem]" : "max-w-[12rem]")}>
      <div className="mb-3 flex flex-col items-center gap-1 text-center">
        {first ? <Crown className={cn(s.crownFloat, "size-7 text-[#f0c35a] drop-shadow-[0_0_12px_rgb(240_195_90/0.8)]")} aria-hidden /> : null}
        <div className="max-w-full truncate px-1 text-sm font-semibold">{p.holder ?? <span className="text-[#f4efe2]/45">در انتظار قهرمان</span>}</div>
        <div className={cn("font-display leading-tight", first ? "text-2xl sm:text-4xl" : "text-lg sm:text-2xl")}>
          <GoldText className={cn(final && p.holder && p.qualified === false && "line-through opacity-50")}>{money(p.cents)}</GoldText>
        </div>
        <div className="text-[11px] text-[#f4efe2]/55">{first ? "جک‌پات" : `${ordinalFa(p.rank)} · استخر جانبی`}</div>
        {p.perk ? (
          <div className="inline-flex items-center gap-1 text-[11px] text-[#f4efe2]/75">
            <Gift className="size-3 text-[#f0c35a]" aria-hidden />
            {p.perk}
          </div>
        ) : null}
        {final && p.holder && p.qualified === false ? <div className="text-[11px] text-[#f0a37a]">شروط را نداشت</div> : null}
      </div>
      <div className={cn(s.pillar, style.cls, style.h, "flex w-full flex-col items-center justify-start pt-3 sm:pt-4")}>
        <Icon className={cn("size-5 sm:size-6", style.tone)} aria-hidden />
        <span className={cn("font-display text-4xl leading-none sm:text-6xl", style.tone)}>{faNum(p.rank)}</span>
      </div>
    </div>
  );
}

export function Podium({ places, final }: { places: Place[]; final: boolean }) {
  const byRank = new Map(places.map((p) => [p.rank, p]));
  const top = [2, 1, 3].map((r) => byRank.get(r)).filter((p): p is Place => Boolean(p));
  const rest = places.filter((p) => p.rank > 3);
  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex items-end justify-center gap-2 sm:gap-5">
        {top.map((p) => (
          <PodiumPlace key={p.rank} p={p} final={final} />
        ))}
      </div>
      <div aria-hidden className="mx-auto h-3 max-w-3xl rounded-b-2xl bg-gradient-to-b from-[#d6ab52]/40 to-transparent" />
      {rest.length ? (
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {rest.map((p) => (
            <div key={p.rank} className={cn(s.glass, "w-[calc(50%-0.4rem)] max-w-[14rem] rounded-2xl px-4 py-4 text-center sm:w-56")}>
              <div className="text-xs text-[#f4efe2]/60">نفر {ordinalFa(p.rank)}</div>
              <div className="mt-1 font-display text-xl">
                <GoldText>{money(p.cents)}</GoldText>
              </div>
              <div className="mt-1 truncate text-xs text-[#f4efe2]/75">{p.holder ?? "—"}</div>
              {p.perk ? (
                <div className="mt-2 inline-flex items-center gap-1 text-[11px] text-[#f4efe2]/70">
                  <Gift className="size-3 text-[#f0c35a]" aria-hidden />
                  {p.perk}
                </div>
              ) : null}
              {final && p.holder && p.qualified === false ? <div className="mt-1 text-[11px] text-[#f0a37a]">شروط را نداشت</div> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}


export type ArenaRow = {
  entryId: string;
  name: string;
  rank: number | null;
  metrics: Metrics;
  jackpotOk: boolean;
  secondaryOk: boolean;
  status?: "pending" | "active" | "disqualified";
  lost?: boolean;
  attempt?: number;
  mine?: boolean;
  showFlag?: boolean;
};

const MEDAL = ["", "bg-[#f0c35a] text-[#2a1c03]", "bg-[#d5ddda] text-[#18201d]", "bg-[#d99a66] text-[#2a160a]"];

export function ArenaBoard({ rows, awards }: { rows: ArenaRow[]; awards?: Award[] }) {
  if (!rows.length) {
    return (
      <div className={cn(s.glass, "mx-auto max-w-xl rounded-3xl px-6 py-12 text-center")}>
        <Trophy className="mx-auto size-8 text-[#d6ab52]" aria-hidden />
        <p className="mt-3 font-display text-xl">جایگاه اول هنوز خالی است</p>
        <p className="mt-2 text-sm text-[#f4efe2]/60">اولین نفری باشید که اسمش روی این جدول می‌نشیند.</p>
      </div>
    );
  }
  return (
    <div className={cn(s.glass, "mx-auto max-w-4xl overflow-x-auto rounded-3xl")}>
      <table className="w-full min-w-[36rem] border-collapse text-center text-sm">
        <thead>
          <tr className="text-[11px] text-[#f4efe2]/55">
            <th className="px-3 py-4 font-medium">رتبه</th>
            <th className="px-3 py-4 font-medium">معامله‌گر</th>
            <th className="px-3 py-4 font-medium">سود خالص</th>
            <th className="px-3 py-4 font-medium">معاملات</th>
            <th className="px-3 py-4 font-medium">دراودان کل</th>
            <th className="px-3 py-4 font-medium">{awards ? "جایزه" : "وضعیت جایزه"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const won = awards?.filter((a) => a.entryId === r.entryId).reduce((a, w) => a + w.prizeCents, 0) ?? 0;
            const ok = r.rank === 1 ? r.jackpotOk : r.secondaryOk;
            return (
              <tr
                key={r.entryId}
                className={cn(
                  "border-t border-white/[0.06]",
                  r.rank === 1 && s.rowGold,
                  r.mine && "bg-[#8fe3b0]/[0.07] shadow-[inset_0_0_0_1px_rgb(143_227_176/0.35)]",
                  (r.status === "disqualified" || r.lost) && "opacity-55",
                )}
              >
                <td className="px-3 py-3.5">
                  <span
                    className={cn(
                      "num mx-auto inline-flex size-8 items-center justify-center rounded-full text-xs font-bold",
                      r.rank && r.rank <= 3 ? MEDAL[r.rank] : "bg-white/[0.07] text-[#f4efe2]/80",
                    )}
                  >
                    {r.rank === 1 ? <Crown className="size-4" aria-label="اول" /> : r.rank ? faNum(r.rank) : "—"}
                  </span>
                </td>
                <td className="px-3 py-3.5 font-semibold whitespace-nowrap">
                  {r.name}
                  {r.mine ? <span className="ms-1.5 text-xs font-normal text-[#8fe3b0]">(شما)</span> : null}
                  {r.status === "disqualified" ? (
                    <span className="block text-[11px] font-normal text-[#f08a7f]">رد صلاحیت</span>
                  ) : r.lost ? (
                    <span className="block text-[11px] font-normal text-[#f08a7f]">حساب از دست رفته</span>
                  ) : (r.attempt ?? 1) > 1 ? (
                    <span className="block text-[11px] font-normal text-[#f4efe2]/50">تلاش {faNum(r.attempt!)}</span>
                  ) : null}
                </td>
                <td
                  className={cn("num px-3 py-3.5 font-display text-base whitespace-nowrap", r.metrics.profitPct > 0 ? "text-[#8fe3b0]" : r.metrics.profitPct < 0 ? "text-[#f08a7f]" : "")}
                  dir="ltr"
                >
                  {r.metrics.profitPct > 0 ? "+" : ""}
                  {faNum(r.metrics.profitPct, 2)}٪
                </td>
                <td className="num px-3 py-3.5">{faNum(r.metrics.trades)}</td>
                <td className="num px-3 py-3.5">{pct(r.metrics.maxDrawdownPct, 2)}</td>
                <td className="px-3 py-3.5">
                  {awards ? (
                    won > 0 ? (
                      <span className="font-display text-[#f0c35a]">{money(won)}</span>
                    ) : (
                      <span className="text-[#f4efe2]/40">—</span>
                    )
                  ) : r.rank === null ? (
                    <span className="text-[#f4efe2]/40">—</span>
                  ) : (
                    <span className="inline-flex flex-wrap items-center justify-center gap-1">
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold", ok ? "bg-[#8fe3b0]/15 text-[#8fe3b0]" : "bg-white/[0.06] text-[#f4efe2]/55")}>
                        {r.rank === 1 ? "جک‌پات" : "جایزه"} {ok ? "✓" : "✗"}
                      </span>
                      {r.showFlag && r.metrics.flagged ? <span className="rounded-full bg-[#f08a7f]/15 px-2.5 py-1 text-[11px] font-semibold text-[#f08a7f]">هشدار تقلب</span> : null}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}


function Path({ tone, icon, title, sub, criteria }: { tone: "gold" | "mint"; icon: React.ReactNode; title: string; sub: string; criteria: Criteria }) {
  const rows = criteriaRows(criteria);
  return (
    <div className={cn(tone === "gold" ? s.glassGold : s.glassMint, "flex flex-col items-center rounded-3xl px-5 py-8 text-center sm:px-8")}>
      <div className={cn("flex size-14 items-center justify-center rounded-2xl", tone === "gold" ? "bg-[#d6ab52]/15 text-[#f0c35a]" : "bg-[#8fe3b0]/12 text-[#8fe3b0]")}>{icon}</div>
      <h3 className="mt-4 font-display text-2xl">{title}</h3>
      <p className="mt-2 max-w-xs text-sm leading-7 text-[#f4efe2]/65">{sub}</p>
      <div className={cn(s.divider, "my-6 w-full")} />
      <ul className="grid w-full gap-2.5">
        {rows.map((r) => (
          <li key={r.label} className="flex flex-col items-center gap-0.5">
            <span className="text-xs text-[#f4efe2]/55">{r.label}</span>
            <span className={cn("num font-display text-lg", tone === "gold" ? "text-[#f0c35a]" : "text-[#8fe3b0]")}>{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WinPaths({ jackpot, secondary, lastRank }: { jackpot: Criteria; secondary: Criteria; lastRank: number }) {
  return (
    <div className="mx-auto grid max-w-4xl gap-5 md:grid-cols-2">
      <Path
        tone="gold"
        icon={<Crown className="size-7" aria-hidden />}
        title="مسیر قهرمان"
        sub="جک‌پات فقط مال نفر اولی است که همه این شروط را داشته باشد؛ وگرنه به دوره بعد می‌رود و بزرگ‌تر می‌شود."
        criteria={jackpot}
      />
      <Path
        tone="mint"
        icon={<Sparkles className="size-7" aria-hidden />}
        title="مسیر سکو"
        sub={`نفرات دوم تا ${ordinalFa(lastRank)} با این شروط، استخر جانبی را تقسیم می‌کنند؛ حتی اگر جک‌پات برنده نداشته باشد.`}
        criteria={secondary}
      />
    </div>
  );
}

export function ArenaRules({ items }: { items: string[] }) {
  return (
    <ol className="mx-auto grid max-w-3xl gap-6">
      {items.map((x, i) => (
        <li key={x} className="flex flex-col items-center gap-2 text-center">
          <span className="num flex size-9 items-center justify-center rounded-full border border-[#d6ab52]/50 font-display text-sm text-[#f0c35a]">{faNum(i + 1)}</span>
          <p className="max-w-2xl text-sm leading-8 text-[#f4efe2]/75">{x}</p>
        </li>
      ))}
    </ol>
  );
}
