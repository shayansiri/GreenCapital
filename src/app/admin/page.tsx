import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, CircleDollarSign, KeyRound, LifeBuoy, ReceiptText, Users, Wallet } from "lucide-react";
import { db } from "@/server/db";
import { adminOverview } from "@/server/services/stats";
import { periodStart, RISK_PERIODS, riskStats } from "@/server/services/risk-stats";
import { RiskStatsSection } from "@/components/admin/risk-stats";
import { listAccounts } from "@/server/services/accounts";
import { listTickets } from "@/server/services/tickets";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatTile } from "@/components/dashboard/stat-tile";
import { RevenueChart } from "@/components/admin/revenue-chart";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { LinkPending } from "@/components/ui/link-pending";
import { faDate, faDateTime, faNum, faShortDay, money, sizeLabel, faId } from "@/lib/format";
import { PHASE_LABEL, TICKET_STATUS_LABEL, TICKET_STATUS_TONE, TICKET_TYPE_SHORT } from "@/lib/labels";
import type { TicketType } from "@/server/db/schema";

export const metadata: Metadata = { title: "پنل مدیریت" };

const TYPE_ORDER: TicketType[] = ["phase1_passed", "phase2_passed", "kyc", "withdrawal", "target_prize", "general"];

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const sp = await searchParams;
  const period = RISK_PERIODS.find((d) => String(d) === sp.period) ?? 0;
  const [stats, awaiting, activeTickets, risk] = await Promise.all([
    adminOverview(db, 30),
    listAccounts(db, { status: "awaiting_credentials" }),
    listTickets(db, { status: "active" }),
    riskStats(db, periodStart(period)),
  ]);
  const funnel = [
    { label: "فاز ۱ فعال", n: stats.accounts.phase1 },
    { label: "فاز ۲ فعال", n: stats.accounts.phase2 },
    { label: "حساب واقعی فعال", n: stats.accounts.funded },
  ];
  const funnelMax = Math.max(1, ...funnel.map((f) => f.n));

  return (
    <>
      <PageHeader
        eyebrow={faDate(new Date())}
        title="نمای کلی"
        description={
          <>
            کارهای منتظر شما بالای صفحه است: حساب‌هایی که اطلاعات ورود ندارند و تیکت‌های باز.{" "}
            <a href="#risk" className="text-brand hover:underline">
              آمار و مدیریت ریسک ↓
            </a>
          </>
        }
      />

      <section aria-label="شاخص‌ها" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="فروش ۳۰ روز اخیر" value={money(stats.periodRevenueCents)} icon={<CircleDollarSign className="size-4" aria-hidden />} note={`کل فروش: ${money(stats.revenueCents)}`} />
        <StatTile label="سفارش‌های پرداخت‌شده" value={faNum(stats.paidOrders)} icon={<ReceiptText className="size-4" aria-hidden />} note={`${faNum(stats.users)} معامله‌گر ثبت‌نام‌شده`} />
        <StatTile
          label="در انتظار تخصیص حساب"
          value={faNum(stats.accounts.awaiting)}
          icon={<KeyRound className="size-4" aria-hidden />}
          tone={stats.accounts.awaiting ? "attention" : "default"}
          note="حساب بدون نام کاربری و رمز"
        />
        <StatTile label="سود پرداخت‌شده به معامله‌گران" value={money(stats.payoutsCents)} icon={<Wallet className="size-4" aria-hidden />} tone="gold" note="برداشت‌های تأییدشده" />
      </section>

      <div className="mb-6 grid gap-6 xl:grid-cols-[1fr_22rem]">
        <section className="card p-5" aria-labelledby="rev-title">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="rev-title" className="font-semibold">فروش روزانه چالش‌ها</h2>
            <span className="text-xs text-muted">۳۰ روز اخیر · دلار</span>
          </div>
          <RevenueChart
            points={stats.revenueSeries.map((p) => ({
              label: faShortDay(p.day),
              fullLabel: faDate(p.day),
              cents: p.cents,
              orders: p.orders,
            }))}
          />
        </section>
        <section className="card grid content-start gap-4 p-5" aria-labelledby="funnel-title">
          <h2 id="funnel-title" className="font-semibold">حساب‌های فعال</h2>
          <ul className="grid gap-3">
            {funnel.map((f, i) => (
              <li key={f.label} className="grid gap-1">
                <div className="flex justify-between text-sm">
                  <span className="text-ink-2">{f.label}</span>
                  <span className="font-semibold">{faNum(f.n)}</span>
                </div>
                <div className="h-2 rounded-full bg-chart-track">
                  <div className={`h-full rounded-full ${i === 2 ? "bg-gold" : "bg-brand"}`} style={{ width: `${(f.n / funnelMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm">
            <div>
              <dt className="text-xs text-muted">پاس‌شده (همه فازها)</dt>
              <dd className="mt-0.5 font-semibold text-good">{faNum(stats.accounts.passed)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">ناموفق</dt>
              <dd className="mt-0.5 font-semibold text-bad">{faNum(stats.accounts.failed)}</dd>
            </div>
          </dl>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card overflow-hidden" aria-labelledby="queue-title">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 id="queue-title" className="flex items-center gap-2 font-semibold">
              <KeyRound className="size-4 text-warn" aria-hidden />
              در انتظار تخصیص اطلاعات ورود
            </h2>
            <Link href="/admin/credentials" className="inline-flex items-center gap-1 text-sm text-brand hover:underline">
              همه <ArrowLeft className="size-3.5" aria-hidden />
            </Link>
          </div>
          {awaiting.length ? (
            <ul className="divide-y divide-line">
              {awaiting.slice(0, 6).map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{a.userName}</div>
                    <div className="text-xs text-muted">
                      {PHASE_LABEL[a.phase]} · {sizeLabel(a.startingBalance)} · {faDateTime(a.createdAt)}
                    </div>
                  </div>
                  <Link href={`/admin/credentials#${a.id}`} className={buttonClass("secondary", "sm")}>
                    <LinkPending><KeyRound className="size-4" aria-hidden /></LinkPending>
                    تخصیص
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-8 text-center text-sm text-muted">همه حساب‌ها اطلاعات ورود دارند.</p>
          )}
        </section>

        <section className="card overflow-hidden" aria-labelledby="tickets-title">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 id="tickets-title" className="flex items-center gap-2 font-semibold">
              <LifeBuoy className="size-4 text-brand" aria-hidden />
              تیکت‌های باز
            </h2>
            <Link href="/admin/tickets" className="inline-flex items-center gap-1 text-sm text-brand hover:underline">
              همه <ArrowLeft className="size-3.5" aria-hidden />
            </Link>
          </div>
          <div className="flex flex-wrap gap-2 border-b border-line px-5 py-3">
            {TYPE_ORDER.map((t) => (
              <Link
                key={t}
                href={`/admin/tickets?type=${t}`}
                className="rounded-full border border-line px-3 py-1 text-xs hover:border-brand"
              >
                {TICKET_TYPE_SHORT[t]} <span className="font-bold text-brand">{faNum(stats.openTickets[t] ?? 0)}</span>
              </Link>
            ))}
          </div>
          {activeTickets.length ? (
            <ul className="divide-y divide-line">
              {activeTickets.slice(0, 6).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <Link href={`/admin/tickets/${t.id}`} className="block truncate text-sm font-semibold hover:text-brand">
                      {t.subject}
                    </Link>
                    <div className="text-xs text-muted">
                      {t.userName} · تیکت {faId(t.number)}
                    </div>
                  </div>
                  <Badge tone={TICKET_STATUS_TONE[t.status]}>{TICKET_STATUS_LABEL[t.status]}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-8 text-center text-sm text-muted">تیکت بازی وجود ندارد.</p>
          )}
        </section>
      </div>

      <div id="risk" className="mt-8 scroll-mt-6">
        <RiskStatsSection s={risk} period={period} />
      </div>

      <section className="card mt-6 p-5" aria-labelledby="activity-title">
        <h2 id="activity-title" className="mb-3 flex items-center gap-2 font-semibold">
          <Users className="size-4 text-brand" aria-hidden />
          آخرین رویدادها
        </h2>
        <ol className="grid gap-2">
          {stats.activity.map((a) => (
            <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-line pb-2 text-sm last:border-0">
              <span className="min-w-0">
                <span className="font-semibold">{a.actorName ?? "سیستم"}</span> <span className="text-ink-2">— {a.summary}</span>
              </span>
              <span className="text-xs whitespace-nowrap text-muted">{faDateTime(a.createdAt)}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
