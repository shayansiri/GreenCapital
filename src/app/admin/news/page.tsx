import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Newspaper, TriangleAlert } from "lucide-react";
import { db } from "@/server/db";
import { listPlans } from "@/server/services/plans";
import { newsBetween } from "@/server/services/news";
import { PageHeader } from "@/components/dashboard/page-header";
import { NewsCalendar, type NewsDay } from "@/components/admin/news-calendar";
import { addDays, dayKeyFa } from "@/lib/jalali";
import { NEWS_WINDOW_TEXT, isNewsEntryDay, tehranDay, tehranMoment, weekDays, weekStartOf, weekdayFa } from "@/lib/news";
import { RISK_PHASES, TARGET_RISK_PHASES, parseRiskPhases, phasesText } from "@/lib/risk-rules";
import { sizeLabel } from "@/lib/format";
import { usdText, targetSizeOf } from "@/lib/target";
import { HIDDEN_PLAN_IDS } from "@/server/services/plans";
import { buttonClass } from "@/components/ui/button";

export const metadata: Metadata = { title: "اخبار مهم" };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default async function AdminNewsPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { week } = await searchParams;
  const now = Date.now();
  const thisWeek = weekStartOf(tehranDay(now));
  const start = week && DAY.test(week) ? weekStartOf(week) : thisWeek;
  const keys = weekDays(start);
  const [items, plans] = await Promise.all([
    newsBetween(db, tehranMoment(keys[0], "00:00"), tehranMoment(addDays(keys[6], 1), "00:00") - 1),
    listPlans(db, { kind: "all" }),
  ]);
  const days: NewsDay[] = keys.map((key) => ({ key, weekday: weekdayFa(key), label: dayKeyFa(key) }));
  const remind = start === thisWeek && isNewsEntryDay(now) && items.length === 0;
  const shown = plans.filter((p) => !HIDDEN_PLAN_IDS.includes(p.id));
  const weekLink = (key: string) => (key === thisWeek ? "/admin/news" : `/admin/news?week=${key}`);

  return (
    <>
      <PageHeader
        title="اخبار مهم"
        description={`هر شنبه و یکشنبه، اخبار مهم هفته پیش رو را با ساعت دقیق (به وقت تهران) و ارز آن ثبت کنید. در چالش‌ها و مراحلی که معامله روی خبر ممنوع است، از ${NEWS_WINDOW_TEXT}، معاملات باز نمادهای آن ارز خودکار بسته می‌شوند و معامله تازه‌ای روی آن‌ها باز نمی‌شود.`}
      />

      {remind ? (
        <div role="alert" className="mb-5 flex items-start gap-2 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm leading-7 text-warn">
          <TriangleAlert className="mt-1 size-5 shrink-0" aria-hidden />
          <span>
            امروز {weekdayFa(tehranDay(now))} است و هنوز خبری برای این هفته ثبت نشده. اخبار مهم این هفته را تا پیش از باز شدن بازار ثبت کنید؛ بدون آن، قانون اخبار روی هیچ معامله‌ای
            اجرا نمی‌شود.
          </span>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={weekLink(addDays(start, -7))} className={buttonClass("ghost", "sm")}>
          <ChevronRight className="size-4" aria-hidden />
          هفته قبل
        </Link>
        <h2 className="px-1 text-sm font-semibold">
          هفته {dayKeyFa(keys[0])} تا {dayKeyFa(keys[6])}
          {start === thisWeek ? <span className="ms-2 rounded-full bg-brand-soft px-2 py-0.5 text-xs text-brand">این هفته</span> : null}
        </h2>
        <Link href={weekLink(addDays(start, 7))} className={buttonClass("ghost", "sm")}>
          هفته بعد
          <ChevronLeft className="size-4" aria-hidden />
        </Link>
        {start !== thisWeek ? (
          <Link href="/admin/news" className="ms-auto text-sm text-brand hover:underline">
            برگشت به این هفته
          </Link>
        ) : null}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <NewsCalendar key={start} days={days} items={items} now={now} />

        <aside className="card grid gap-3 p-4 text-sm xl:sticky xl:top-6">
          <div className="flex items-center gap-2">
            <Newspaper className="size-4 text-warn" aria-hidden />
            <h2 className="font-semibold">معامله روی خبر در چالش‌ها</h2>
          </div>
          <p className="text-xs leading-6 text-muted">
            برای هر چالش در «چالش‌ها و قیمت‌ها» مشخص می‌شود که در کدام مراحل معامله روی خبر ممنوع است. تغییر آن ظرف چند ثانیه روی حساب‌های فعال اعمال می‌شود.
          </p>
          <ul className="grid gap-1.5">
            {shown.map((p) => {
              const offered = p.kind === "target" ? TARGET_RISK_PHASES : RISK_PHASES;
              const banned = parseRiskPhases(p.newsPhases).filter((ph) => (offered as readonly string[]).includes(ph));
              const name =
                p.kind === "target" ? (
                  <>
                    چالش هدف <bdi dir="ltr">{usdText(targetSizeOf(p).prizeCents)}</bdi>
                  </>
                ) : (
                  `دو فازی ${sizeLabel(p.accountSize)}`
                );
              return (
                <li key={p.id} className={`flex items-start justify-between gap-3 ${p.isActive ? "" : "opacity-50"}`}>
                  <span>{name}</span>
                  <span className={banned.length ? "text-end text-xs text-warn" : "text-end text-xs text-muted"}>{banned.length ? `ممنوع ${phasesText(banned)}` : "آزاد"}</span>
                </li>
              );
            })}
          </ul>
          <Link href="/admin/plans" className="text-xs text-brand hover:underline">
            تغییر در چالش‌ها و قیمت‌ها ←
          </Link>
        </aside>
      </div>
    </>
  );
}
