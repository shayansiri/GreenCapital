import Link from "next/link";
import { Activity, CircleDollarSign, Gauge, HandCoins, Hourglass, Landmark, ShieldAlert, Trophy, Users, Wallet } from "lucide-react";
import { pctOf, RISK_PERIODS, type FailReasons, type PhaseStats, type RiskStats, type SizeStats } from "@/server/services/risk-stats";
import { StatTile } from "@/components/dashboard/stat-tile";
import { cn } from "@/lib/cn";
import { faNum, money, sizeLabel } from "@/lib/format";

const PERIOD_LABEL: Record<(typeof RISK_PERIODS)[number], string> = { 0: "همه زمان‌ها", 30: "۳۰ روز", 90: "۹۰ روز", 365: "یک سال" };

const pct = (v: number | null, digits = 1) => (v === null ? "—" : `${faNum(Math.round(v * 10 ** digits) / 10 ** digits, digits)}٪`);

const passRate = (p: PhaseStats) => pctOf(p.passed, p.passed + p.failed);

function Pct({ value, good, bad }: { value: number | null; good?: boolean; bad?: boolean }) {
  return <span className={cn("num text-xs font-semibold", value === null ? "text-muted" : good ? "text-good" : bad ? "text-bad" : "text-ink-2")}>{pct(value)}</span>;
}

function SizeRow({ r, total }: { r: SizeStats; total: SizeStats }) {
  const isTotal = r.size === 0;
  const cell = "num whitespace-nowrap";
  return (
    <tr className={cn(isTotal && "bg-surface-2/60 font-semibold")}>
      <th scope="row" className="whitespace-nowrap text-start">
        {isTotal ? "جمع" : sizeLabel(r.size)}
      </th>
      <td className={cell}>
        {faNum(r.sales)}
        {r.free ? <span className="block text-[11px] font-normal text-muted">{faNum(r.free)} رایگان</span> : null}
      </td>
      <td className={cell}>{money(r.revenueCents)}</td>
      <td className={cell}>
        <Pct value={pctOf(r.revenueCents, total.revenueCents)} />
      </td>
      {(["phase1", "phase2"] as const).map((ph) => (
        <PhaseCells key={ph} p={r[ph]} />
      ))}
      <td className={cell}>{faNum(r.funded.issued)}</td>
      <td className={cn(cell, "text-good")}>{faNum(r.funded.active)}</td>
      <td className={cn(cell, "text-bad")}>{faNum(r.funded.failed)}</td>
      <td className={cell}>
        <Pct value={pctOf(r.funded.failed, r.funded.issued)} bad />
      </td>
      <td className={cn(cell, "text-gold")}>{faNum(r.funded.paidOut)}</td>
      <td className={cell}>
        <Pct value={pctOf(r.funded.paidOut, r.funded.issued)} />
      </td>
      <td className={cell}>{faNum(r.payouts)}</td>
      <td className={cell}>{money(r.payoutCents)}</td>
      <td className={cell}>
        <Pct value={pctOf(r.payoutCents, r.revenueCents)} bad={(pctOf(r.payoutCents, r.revenueCents) ?? 0) >= 70} />
      </td>
      <td className={cell}>
        <Pct value={pctOf(r.funded.paidOut, r.sales)} />
      </td>
    </tr>
  );
}

function PhaseCells({ p }: { p: PhaseStats }) {
  const cell = "num whitespace-nowrap";
  return (
    <>
      <td className={cn(cell, "text-good")}>{faNum(p.passed)}</td>
      <td className={cn(cell, "text-bad")}>{faNum(p.failed)}</td>
      <td className={cell}>
        <Pct value={passRate(p)} good />
      </td>
      <td className={cn(cell, "text-ink-2")} title={p.awaiting ? `${faNum(p.awaiting)} در انتظار اطلاعات ورود` : undefined}>
        {faNum(p.active + p.awaiting)}
      </td>
    </>
  );
}

function FailCard({ title, r }: { title: string; r: FailReasons }) {
  const all = r.daily + r.total + r.floating + r.other;
  const rows: [string, number, string][] = [
    ["حد ضرر روزانه", r.daily, "bg-warn"],
    ["حد ضرر کلی", r.total, "bg-bad"],
    ["ریسک شناور", r.floating, "bg-gold"],
    ["تصمیم مدیریت (تخلف و…)", r.other, "bg-ink-2"],
  ];
  return (
    <div className="grid gap-2">
      <div className="flex justify-between text-sm">
        <span className="font-semibold">{title}</span>
        <span className="num text-muted">{faNum(all)} ناموفق</span>
      </div>
      {rows.map(([label, n, color]) => (
        <div key={label} className="grid gap-1">
          <div className="flex justify-between text-xs">
            <span className="text-ink-2">{label}</span>
            <span className="num">
              {faNum(n)}، {pct(pctOf(n, all), 0)}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-chart-track">
            <div className={cn("h-full rounded-full", color)} style={{ width: `${pctOf(n, all) ?? 0}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function RiskStatsSection({ s, period }: { s: RiskStats; period: number }) {
  const t = s.total;
  const net = t.revenueCents - t.payoutCents;
  const payoutRatio = pctOf(t.payoutCents, t.revenueCents);
  const funnel = [
    { label: "فروش چالش", n: t.sales },
    { label: "پاس فاز ۱", n: t.phase1.passed },
    { label: "پاس فاز ۲", n: t.phase2.passed },
    { label: "حساب واقعی صادرشده", n: t.funded.issued },
    { label: "رسیده به برداشت سود", n: t.funded.paidOut },
  ];
  const tourNet = s.tournaments.feesCents - s.tournaments.prizesPaidCents - s.tournaments.prizesPendingCents;

  return (
    <section className="mb-6 grid gap-5" aria-labelledby="risk-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="risk-title" className="flex items-center gap-2 text-lg font-semibold">
            <Gauge className="size-5 text-brand" aria-hidden />
            آمار و مدیریت ریسک
          </h2>
          <p className="mt-1 text-xs leading-6 text-muted">
            چالش‌هایی که در این بازه فروخته شده‌اند و وضعیت امروزشان. درصد پاس = پاس ÷ (پاس + ناموفق)؛ حساب‌های در جریان در آن حساب نمی‌شوند.
          </p>
        </div>
        <nav className="flex flex-wrap gap-1 rounded-full border border-line p-1 text-sm" aria-label="بازه آمار">
          {RISK_PERIODS.map((d) => (
            <Link
              key={d}
              href={d ? `/admin?period=${d}#risk` : "/admin#risk"}
              className={cn("rounded-full px-3 py-1", period === d ? "bg-brand font-semibold text-brand-ink" : "text-ink-2 hover:text-ink")}
            >
              {PERIOD_LABEL[d]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="تعداد فروش چالش"
          value={faNum(t.sales)}
          icon={<Activity className="size-4" aria-hidden />}
          note={`${faNum(s.buyers.unique)} خریدار، ${faNum(t.free)} رایگان`}
        />
        <StatTile
          label="مبلغ فروش"
          value={money(t.revenueCents)}
          icon={<CircleDollarSign className="size-4" aria-hidden />}
          note={t.discountCents ? `تخفیف داده‌شده: ${money(t.discountCents)}` : "بدون تخفیف"}
        />
        <StatTile
          label="سود پرداخت‌شده"
          value={money(t.payoutCents)}
          icon={<Wallet className="size-4" aria-hidden />}
          tone="gold"
          note={`${faNum(t.payouts)} برداشت، خالص ${money(net)}`}
        />
        <StatTile
          label="نسبت پرداخت به فروش"
          value={pct(payoutRatio)}
          icon={<Gauge className="size-4" aria-hidden />}
          tone={(payoutRatio ?? 0) >= 70 ? "attention" : "default"}
          note="هرچه کمتر، حاشیه سود بیشتر"
        />
        <StatTile
          label="رسیدن به حساب واقعی"
          value={pct(pctOf(t.funded.issued, t.sales))}
          icon={<Landmark className="size-4" aria-hidden />}
          note={`${faNum(t.funded.issued)} از ${faNum(t.sales)} چالش`}
        />
        <StatTile
          label="رسیدن به برداشت سود"
          value={pct(pctOf(t.funded.paidOut, t.sales))}
          icon={<HandCoins className="size-4" aria-hidden />}
          note={`${pct(pctOf(t.funded.paidOut, t.funded.issued))} از حساب‌های واقعی`}
        />
        <StatTile
          label="تعهد فعلی (سهم سود معامله‌گران)"
          value={money(s.liabilityCents)}
          icon={<ShieldAlert className="size-4" aria-hidden />}
          tone={s.liabilityCents ? "attention" : "default"}
          note={`سرمایه ${faNum(t.funded.active)} حساب واقعی فعال: ${money(s.fundedCapital * 100)}`}
        />
        <StatTile
          label="برداشت در انتظار تأیید"
          value={money(s.pendingPayoutCents)}
          icon={<Hourglass className="size-4" aria-hidden />}
          tone={s.pendingPayouts ? "attention" : "default"}
          note={`${faNum(s.pendingPayouts)} تیکت باز (همه زمان‌ها)`}
        />
      </div>

      <div className="card grid gap-3 p-5">
        <h3 className="font-semibold">مسیر چالش‌ها</h3>
        <ul className="grid gap-3">
          {funnel.map((f, i) => {
            const ofSales = pctOf(f.n, t.sales);
            const ofPrev = i ? pctOf(f.n, funnel[i - 1].n) : null;
            return (
              <li key={f.label} className="grid gap-1">
                <div className="flex flex-wrap justify-between gap-x-3 text-sm">
                  <span className="text-ink-2">{f.label}</span>
                  <span>
                    <b className="num">{faNum(f.n)}</b>
                    <span className="num ms-2 text-xs text-muted">{pct(ofSales)} از فروش</span>
                    {i ? <span className="num ms-2 text-xs text-muted">({pct(ofPrev)} از مرحله قبل)</span> : null}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-chart-track">
                  <div className={cn("h-full rounded-full", i >= 3 ? "bg-gold" : "bg-brand")} style={{ width: `${Math.max(ofSales ?? 0, f.n ? 1 : 0)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-line px-5 py-4">
          <h3 className="font-semibold">به تفکیک بالانس چالش</h3>
          <p className="mt-1 text-xs leading-6 text-muted">
            «در جریان»: حساب فعال یا در انتظار اطلاعات ورود. حساب واقعی و برداشت برای هر چالش یک بار شمرده می‌شود (حساب‌های جایگزین بعد از برداشت همان چالش‌اند).
          </p>
        </div>
        {s.bySize.length ? (
          <div className="overflow-x-auto">
            <table className="data-table text-[13px]">
              <thead>
                <tr>
                  <th rowSpan={2}>بالانس</th>
                  <th colSpan={3} className="text-center">فروش</th>
                  <th colSpan={4} className="text-center">فاز ۱</th>
                  <th colSpan={4} className="text-center">فاز ۲</th>
                  <th colSpan={6} className="text-center">حساب واقعی</th>
                  <th colSpan={4} className="text-center">برداشت سود</th>
                </tr>
                <tr>
                  <th>تعداد</th>
                  <th>مبلغ</th>
                  <th>سهم</th>
                  {["phase1", "phase2"].map((ph) => (
                    <PhaseHeads key={ph} />
                  ))}
                  <th>صادرشده</th>
                  <th>فعال</th>
                  <th>ناموفق</th>
                  <th>٪ ناموفق</th>
                  <th>به برداشت رسیده</th>
                  <th>٪ برداشت</th>
                  <th>تعداد</th>
                  <th>مبلغ</th>
                  <th title="مبلغ برداشت ÷ مبلغ فروش">٪ از فروش</th>
                  <th title="چالش‌هایی که به برداشت رسیده‌اند ÷ چالش‌های فروخته‌شده">٪ چالش‌ها</th>
                </tr>
              </thead>
              <tbody>
                {s.bySize.map((r) => (
                  <SizeRow key={r.size} r={r} total={t} />
                ))}
                <SizeRow r={t} total={t} />
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-muted">در این بازه چالشی فروخته نشده است.</p>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="card grid content-start gap-4 p-5">
          <h3 className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="size-4 text-bad" aria-hidden />
            علت ناموفق شدن
          </h3>
          <FailCard title="فاز ۱" r={s.failReasons.phase1} />
          <FailCard title="فاز ۲" r={s.failReasons.phase2} />
          <FailCard title="حساب واقعی" r={s.failReasons.funded} />
        </div>
        <div className="card grid content-start gap-3 p-5">
          <h3 className="flex items-center gap-2 font-semibold">
            <Users className="size-4 text-brand" aria-hidden />
            رفتار معامله‌گران
          </h3>
          <dl className="grid gap-2.5 text-sm">
            {(
              [
                ["میانگین روز تا پاس فاز ۱", s.avgDaysToPass.phase1 === null ? "—" : `${faNum(Math.round(s.avgDaysToPass.phase1 * 10) / 10, 1)} روز`],
                ["میانگین روز تا پاس فاز ۲", s.avgDaysToPass.phase2 === null ? "—" : `${faNum(Math.round(s.avgDaysToPass.phase2 * 10) / 10, 1)} روز`],
                ["خریداران", faNum(s.buyers.unique)],
                ["خرید دوباره (بیش از یک چالش)", `${faNum(s.buyers.repeat)} نفر، ${pct(pctOf(s.buyers.repeat, s.buyers.unique))}`],
                ["میانگین چالش برای هر خریدار", s.buyers.unique ? faNum(Math.round((t.sales / s.buyers.unique) * 100) / 100, 2) : "—"],
                ["میانگین مبلغ هر فروش", t.sales - t.free ? money(Math.round(t.revenueCents / (t.sales - t.free))) : "—"],
                ["چالش‌های رایگان", `${faNum(t.free)}، ${pct(pctOf(t.free, t.sales))}`],
                ["میانگین برداشت", t.payouts ? money(Math.round(t.payoutCents / t.payouts)) : "—"],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-2">{k}</dt>
                <dd className="num font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="card grid content-start gap-3 p-5">
          <h3 className="flex items-center gap-2 font-semibold">
            <Trophy className="size-4 text-gold" aria-hidden />
            تورنومنت‌ها
          </h3>
          <dl className="grid gap-2.5 text-sm">
            {(
              [
                ["ورودی‌های دریافتی", money(s.tournaments.feesCents)],
                ["جوایز پرداخت‌شده", money(s.tournaments.prizesPaidCents)],
                ["جوایز در انتظار پرداخت", money(s.tournaments.prizesPendingCents)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-2">{k}</dt>
                <dd className="num font-semibold">{v}</dd>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2.5">
              <dt className="text-ink-2">خالص (ورودی منهای جوایز)</dt>
              <dd className={cn("num font-semibold", tourNet < 0 ? "text-bad" : "text-good")}>{money(tourNet)}</dd>
            </div>
          </dl>
          <p className="text-xs leading-6 text-muted">مبلغ پایه جوایز که از طرف مجموعه گذاشته می‌شود، جزو جوایز است.</p>
        </div>
      </div>
    </section>
  );
}

function PhaseHeads() {
  return (
    <>
      <th>پاس</th>
      <th>ناموفق</th>
      <th>٪ پاس</th>
      <th>در جریان</th>
    </>
  );
}
