import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, gt, isNotNull, or } from "drizzle-orm";
import { CandlestickChart, Coins, Crown, Gift, Medal, RotateCcw, Users } from "lucide-react";
import { db } from "@/server/db";
import { tournamentEntries, users } from "@/server/db/schema";
import { computeStandings, getTournament, parseResults, phaseOf, type StandingRow } from "@/server/services/tournaments";
import { listPlans } from "@/server/services/plans";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatTile } from "@/components/dashboard/stat-tile";
import { Notice } from "@/components/ui/notice";
import { Badge } from "@/components/ui/badge";
import { PhaseBadge } from "@/components/tournament/phase-badge";
import { CriteriaCompare, Leaderboard, PrizeBoard, type BoardRow } from "@/components/tournament/parts";
import { DisqualifyControl, PaidControl, ReinstateControl, StepButton } from "@/components/tournament/admin-controls";
import { TournamentForm } from "@/components/tournament/tournament-form";
import { AdminCertificateNameForm } from "@/components/tournament/certificate-forms";
import { certificateSrc } from "@/components/tournament/arena/hall-of-fame";
import { formValues } from "@/components/tournament/form-values";
import { faDateTime, faNum, money, sizeLabel } from "@/lib/format";
import { earlyBonusText, parseRules } from "@/lib/tournament";
import { payoutMethodInfo } from "@/config/business";

export const metadata: Metadata = { title: "تورنومنت" };

export default async function AdminTournamentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const [{ id }, { saved }] = await Promise.all([params, searchParams]);
  const [t, planList] = await Promise.all([getTournament(db, id), listPlans(db)]);
  if (!t) notFound();
  const now = new Date();
  const phase = phaseOf(t, now);
  const rules = parseRules(t.rules);
  const results = parseResults(t.results);
  const live = phase === "finalized" || phase === "published" ? null : await computeStandings(db, t);
  const rows: (StandingRow | (Omit<StandingRow, "email"> & { email?: string }))[] = live?.rows ?? results?.rows ?? [];
  const pools = live?.pools ?? results?.pools ?? { jackpotCents: 0, secondaryCents: 0 };
  const fees = live?.feesCents ?? results?.feesCents ?? 0;
  const allocation = live?.allocation ?? results?.allocation;
  const awards = live ? undefined : results?.allocation.awards;
  const editable = phase === "draft" || phase === "upcoming" || phase === "running" || phase === "ended";
  const canJudge = t.status === "open" || t.status === "finalized";

  const winners =
    t.status === "published"
      ? await db
          .select({ entry: tournamentEntries, name: users.name, email: users.email })
          .from(tournamentEntries)
          .innerJoin(users, eq(users.id, tournamentEntries.userId))
          .where(and(eq(tournamentEntries.tournamentId, id), or(gt(tournamentEntries.prizeCents, 0), isNotNull(tournamentEntries.perk))))
          .orderBy(tournamentEntries.rank)
      : [];

  const given = rows.filter((r) => "bonus" in r && r.bonus).length;
  const board: BoardRow[] = rows.map((r) => ({ ...r, name: r.name + (r.login ? ` · ${r.login}` : ""), showFlag: true }));
  const byEntry = new Map(rows.map((r) => [r.entryId, r]));

  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/admin/tournaments" className="hover:underline">
            Trade Jackpot
          </Link>
        }
        title={t.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <PhaseBadge phase={phase} />
            <span>
              {faDateTime(t.startsAt)} تا {faDateTime(t.endsAt)} · حساب {sizeLabel(t.startingBalance)} · اهرم <span dir="ltr">{t.leverage}</span>
            </span>
          </span>
        }
        actions={
          <>
            {phase === "draft" ? (
              <StepButton id={id} step="open" variant="primary" confirm="با انتشار، تورنومنت برای همه معامله‌گرها نمایش داده می‌شود و زمان‌بندی، شروط و تقسیم جوایز دیگر تغییر نمی‌کند. ادامه می‌دهید؟">
                انتشار و باز کردن ثبت‌نام
              </StepButton>
            ) : null}
            {phase === "ended" ? (
              <StepButton id={id} step="finalize" variant="primary">
                محاسبه نتایج
              </StepButton>
            ) : null}
            {phase === "finalized" ? (
              <>
                <StepButton id={id} step="finalize">محاسبه دوباره</StepButton>
                <StepButton id={id} step="publish" variant="primary" confirm="نتایج برای شرکت‌کننده‌ها اعلام و حساب‌های تورنومنت بسته می‌شود. این کار برگشت ندارد. ادامه می‌دهید؟">
                  اعلام نتایج
                </StepButton>
              </>
            ) : null}
            {phase === "draft" || phase === "upcoming" || phase === "running" ? (
              <StepButton id={id} step="cancel" variant="ghost" confirm="تورنومنت لغو شود؟">
                لغو
              </StepButton>
            ) : null}
          </>
        }
      />
      {saved ? <Notice>پیش‌نویس تورنومنت ساخته شد. پس از بررسی، آن را منتشر کنید.</Notice> : null}
      {phase === "ended" ? (
        <div className="mb-5 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm leading-7 text-warn">
          تورنومنت تمام شده است. پیش از محاسبه، هشدارهای تقلب شرکت‌کننده‌ها را در «تشخیص تقلب» بررسی کنید؛ بعد از محاسبه هم تا اعلام نتایج می‌توانید کسی را رد صلاحیت و دوباره محاسبه کنید.
        </div>
      ) : null}
      {phase === "finalized" ? (
        <div className="mb-5 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm leading-7 text-warn">
          نتایج محاسبه و ثابت شد اما هنوز اعلام نشده است. جدول زیر را بررسی کنید و بعد «اعلام نتایج» را بزنید.
        </div>
      ) : null}

      {rules.earlyBonus.count ? (
        <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-gold/30 bg-gold-soft/60 px-4 py-3 text-sm">
          <Gift className="size-4 text-gold" aria-hidden />
          <span>{earlyBonusText(rules.earlyBonus, sizeLabel)}</span>
          <span className="num font-semibold">
            · داده‌شده: {faNum(given)} از {faNum(rules.earlyBonus.count)}
          </span>
          <span className="text-xs text-muted">(حساب‌ها در «حساب‌های معاملاتی» و، اگر تحویل خودکار خاموش است، در «تخصیص حساب»)</span>
        </div>
      ) : null}
      {rules.retries || rules.lossLimits.dailyPct !== null || rules.lossLimits.totalPct !== null ? (
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line bg-surface-2/60 px-4 py-3 text-sm">
          <RotateCcw className="size-4 text-brand" aria-hidden />
          <span>
            حد ضرر روزانه: <span className="num font-semibold">{rules.lossLimits.dailyPct !== null ? `${faNum(rules.lossLimits.dailyPct, 2)}٪` : "ندارد"}</span>
          </span>
          <span>
            حد ضرر کلی: <span className="num font-semibold">{rules.lossLimits.totalPct !== null ? `${faNum(rules.lossLimits.totalPct, 2)}٪` : "ندارد"}</span>
          </span>
          <span>
            تلاش مجدد: <span className="num font-semibold">{rules.retries ? `${faNum(rules.retries)} بار` : "ندارد"}</span>
          </span>
          {live ? (
            <span className="text-ink-2">
              حساب از دست رفته اکنون: <span className="num font-semibold">{faNum(live.rows.filter((r) => r.lost).length)}</span>، تلاش‌های مجدد انجام‌شده:{" "}
              <span className="num font-semibold">{faNum(live.rows.reduce((a, r) => a + r.attempt - 1, 0))}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="شرکت‌کننده" value={faNum(rows.length)} note={t.maxEntries ? `ظرفیت ${faNum(t.maxEntries)}` : "بدون سقف"} icon={<Users className="size-4" aria-hidden />} />
        <StatTile label="ورودی‌های دریافتی" value={money(fees)} note={t.entryFeeCents ? `هر نفر ${money(t.entryFeeCents)}` : "ثبت‌نام رایگان"} icon={<Coins className="size-4" aria-hidden />} />
        <StatTile label="جک‌پات" value={money(pools.jackpotCents)} tone="gold" icon={<Crown className="size-4" aria-hidden />} />
        <StatTile
          label="استخر جانبی"
          value={money(pools.secondaryCents)}
          note={allocation ? `انتقال به دوره بعد: ${money(allocation.rolloverJackpotCents + allocation.rolloverSecondaryCents)}` : undefined}
          icon={<Medal className="size-4" aria-hidden />}
        />
      </div>

      <section className="mb-8">
        <h2 className="mb-3 font-semibold">{phase === "finalized" || phase === "published" ? "جوایز" : "جوایز اگر همین حالا تمام شود"}</h2>
        <PrizeBoard pools={pools} rules={rules} awards={awards} />
      </section>

      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">رتبه‌بندی</h2>
          {live?.openTrades ? <span className="text-xs text-muted">{faNum(live.openTrades)} معامله باز · سود با اکوییتی لحظه‌ای</span> : null}
        </div>
        <Leaderboard
          rows={board}
          splits={rules.secondarySplits.length}
          awards={awards}
          extraHead=""
          extra={(r) => {
            const row = byEntry.get(r.entryId);
            return (
              <div className="flex flex-col items-start gap-1.5">
                {row?.accountId ? (
                  <Link href={`/trade/${row.accountId}`} className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
                    <CandlestickChart className="size-3.5" aria-hidden />
                    پلتفرم
                  </Link>
                ) : null}
                <Link href={`/admin/users/${row?.userId}`} className="text-xs text-brand hover:underline">
                  کاربر
                </Link>
                {row && "bonus" in row && row.bonus ? (
                  <span className="inline-flex items-center gap-1 text-xs text-gold">
                    <Gift className="size-3.5" aria-hidden />
                    حساب چالش جایزه
                  </span>
                ) : null}
                {canJudge && r.status === "active" ? <DisqualifyControl entryId={r.entryId} tournamentId={id} /> : null}
                {canJudge && r.status === "disqualified" ? (
                  <>
                    {row?.disqualifiedReason ? <span className="max-w-48 text-xs text-bad">{row.disqualifiedReason}</span> : null}
                    <ReinstateControl entryId={r.entryId} tournamentId={id} />
                  </>
                ) : null}
              </div>
            );
          }}
        />
      </section>

      {t.status === "published" ? (
        <section className="mb-8">
          <h2 className="mb-3 font-semibold">پرداخت جوایز</h2>
          {winners.length === 0 ? (
            <div className="card p-6 text-sm text-muted">جایزه‌ای به کسی نرسید.</div>
          ) : (
            <div className="card overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>رتبه</th>
                    <th>برنده</th>
                    <th>جایزه</th>
                    <th>کیف پول</th>
                    <th>وضعیت</th>
                    <th>گواهی برنده</th>
                  </tr>
                </thead>
                <tbody>
                  {winners.map(({ entry, name, email }) => (
                    <tr key={entry.id}>
                      <td className="num">{faNum(entry.rank ?? 0)}</td>
                      <td>
                        {name}
                        <span className="block text-xs text-muted">{email}</span>
                      </td>
                      <td className="num whitespace-nowrap font-semibold">
                        {money(entry.prizeCents ?? 0)}
                        {entry.perk ? <span className="block text-xs font-normal text-ink-2">{entry.perk}</span> : null}
                      </td>
                      <td className="text-xs">
                        {entry.payoutAddress ? (
                          <>
                            {payoutMethodInfo(entry.payoutMethod)?.label}
                            <span className="ltr block font-mono break-all">{entry.payoutAddress}</span>
                          </>
                        ) : (
                          <span className="text-muted">هنوز ثبت نکرده</span>
                        )}
                      </td>
                      <td>
                        {entry.payoutStatus === "paid" ? (
                          <>
                            <Badge tone="good">پرداخت شد</Badge>
                            <span className="ltr mt-1 block font-mono text-xs break-all text-muted">{entry.payoutRef}</span>
                          </>
                        ) : entry.prizeCents ? (
                          <PaidControl entryId={entry.id} tournamentId={id} />
                        ) : (
                          <span className="text-xs text-muted">فقط جایزه غیرنقدی</span>
                        )}
                      </td>
                      <td className="min-w-56">
                        {entry.certificateNumber ? (
                          <div className="mb-1.5 flex flex-wrap items-center gap-x-2 text-xs">
                            <a href={certificateSrc(entry.id, entry.certificateVersion)} target="_blank" rel="noopener" className="ltr font-mono text-brand hover:underline">
                              {entry.certificateNumber}
                            </a>
                            <Badge tone={entry.certificatePublic ? "good" : "neutral"}>{entry.certificatePublic ? "در تالار افتخارات" : "پنهان"}</Badge>
                          </div>
                        ) : (
                          <span className="mb-1.5 block text-xs text-muted">برنده هنوز صادر نکرده</span>
                        )}
                        <AdminCertificateNameForm entryId={entry.id} tournamentId={id} name={entry.certificateName} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <section className="mb-8">
        <h2 className="mb-3 font-semibold">شروط</h2>
        <CriteriaCompare jackpot={rules.jackpot} secondary={rules.secondary} />
      </section>

      {editable ? (
        <section>
          <h2 className="mb-3 font-semibold">تنظیمات</h2>
          <TournamentForm
            id={id}
            values={formValues(t, {}, t.status === "draft")}
            locked={t.status !== "draft"}
            plans={planList.map((p) => ({ id: p.id, label: `${sizeLabel(p.accountSize)} · ${p.name}${p.isActive ? "" : " (غیرفعال)"}` }))}
          />
        </section>
      ) : null}
    </>
  );
}
