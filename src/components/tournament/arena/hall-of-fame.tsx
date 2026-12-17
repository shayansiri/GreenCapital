import Link from "next/link";
import { ArrowLeft, Crown, Gift, Medal, ScrollText } from "lucide-react";
import type { HallOfFameTournament } from "@/server/services/tournament-certificates";
import { cn } from "@/lib/cn";
import { faDate, faNum, money } from "@/lib/format";
import { ordinalFa, publicName } from "@/lib/tournament";
import { GoldText } from "./arena";
import s from "./arena.module.css";

const MEDAL = ["", "bg-[#f0c35a] text-[#2a1c03]", "bg-[#d5ddda] text-[#18201d]", "bg-[#d99a66] text-[#2a160a]"];

export const certificateSrc = (entryId: string, version: number, opts: { thumb?: boolean; download?: boolean } = {}) =>
  `/api/tournament-certificates/${entryId}?v=${version}${opts.thumb ? "&size=thumb" : ""}${opts.download ? "&download=1" : ""}`;

export function HallOfFame({ list, viewerId, moreHref }: { list: HallOfFameTournament[]; viewerId?: string; moreHref?: string }) {
  return (
    <div className="mx-auto grid max-w-5xl gap-10">
      {list.map((t) => (
        <article key={t.id} className={cn(s.glass, "rounded-3xl px-4 py-7 sm:px-7")}>
          <header className="flex flex-col items-center gap-1 text-center">
            <h3 className="font-display text-2xl">
              <GoldText>{t.name}</GoldText>
            </h3>
            <p className="text-xs text-[#f4efe2]/55">نتایج: {faDate(t.publishedAt ?? t.endsAt)}</p>
          </header>
          {t.winners.length ? (
            <ul className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {t.winners.map((w) => {
                const own = w.userId === viewerId;
                return (
                  <li
                    key={w.entryId}
                    className={cn(
                      "flex flex-col overflow-hidden rounded-2xl bg-black/25 ring-1",
                      w.jackpot ? "ring-[#d6ab52]/60 shadow-[0_18px_50px_-24px_rgb(240_195_90/0.55)]" : "ring-white/10",
                      own && "ring-[#8fe3b0]/60",
                    )}
                  >
                    {w.certificate ? (
                      <a
                        href={certificateSrc(w.entryId, w.certificate.version)}
                        target="_blank"
                        rel="noopener"
                        className="group relative block aspect-[1600/1131] overflow-hidden bg-[#0b0a08]"
                        aria-label={`گواهی برنده رتبه ${ordinalFa(w.rank)}، ${w.certificate.number}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={certificateSrc(w.entryId, w.certificate.version, { thumb: true })}
                          alt={`گواهی برنده رتبه ${ordinalFa(w.rank)} ${t.name}`}
                          loading="lazy"
                          width={800}
                          height={566}
                          className="size-full object-cover transition duration-300 group-hover:scale-[1.03]"
                        />
                        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pt-6 pb-2 text-start text-[11px] text-[#f4efe2]/80 opacity-0 transition group-hover:opacity-100">
                          مشاهده گواهی در اندازه کامل
                        </span>
                      </a>
                    ) : (
                      <div className="flex aspect-[1600/1131] flex-col items-center justify-center gap-2 bg-[radial-gradient(closest-side,rgb(214_171_82/0.16),transparent)] text-center">
                        <ScrollText className="size-8 text-[#d6ab52]/70" aria-hidden />
                        <span className="px-4 text-xs leading-6 text-[#f4efe2]/45">
                          {own ? "گواهی شما هنوز صادر نشده یا پنهان است" : "گواهی این برنده نمایش داده نمی‌شود"}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-3 px-4 py-3.5">
                      <span
                        className={cn(
                          "num inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                          MEDAL[w.rank] ?? "bg-white/[0.07] text-[#f4efe2]/80",
                        )}
                        aria-label={`رتبه ${ordinalFa(w.rank)}`}
                      >
                        {w.rank === 1 ? <Crown className="size-4" aria-hidden /> : faNum(w.rank)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">
                          {own ? w.name : publicName(w.name)}
                          {own ? <span className="ms-1.5 text-xs font-normal text-[#8fe3b0]">(شما)</span> : null}
                        </div>
                        <div className="text-xs text-[#f4efe2]/55">
                          {w.jackpot ? "برنده جک‌پات" : `نفر ${ordinalFa(w.rank)}`}
                        </div>
                      </div>
                      <div className="shrink-0 text-end">
                        {w.prizeCents ? (
                          <div className={cn("num font-display", w.jackpot ? "text-lg text-[#f0c35a]" : "text-[#f4efe2]")}>{money(w.prizeCents)}</div>
                        ) : null}
                        {w.perk ? (
                          <div className="flex max-w-36 items-center justify-end gap-1 text-[11px] text-[#f4efe2]/60" title={w.perk}>
                            <Gift className="size-3 shrink-0" aria-hidden />
                            <span className="truncate">{w.perk}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-6 flex items-center justify-center gap-2 text-center text-sm text-[#f4efe2]/55">
              <Medal className="size-4 shrink-0" aria-hidden />
              در این دوره هیچ رتبه‌ای شروط جوایز را نداشت و جوایز به دوره بعد منتقل شد.
            </p>
          )}
        </article>
      ))}
      {moreHref ? (
        <Link href={moreHref} className="mx-auto inline-flex items-center gap-1.5 text-sm font-semibold text-[#f0c35a] hover:underline">
          تاریخچه کامل برندگان و گواهی‌ها
          <ArrowLeft className="size-4" aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}
