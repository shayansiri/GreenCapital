import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { listPlans } from "@/server/services/plans";
import { getRuleSet } from "@/server/services/site-rules";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SectionHeading } from "@/components/marketing/section-heading";
import { RuleList } from "@/components/rules/rule-list";
import { RulesKindSwitch } from "@/components/rules/kind-switch";
import { buttonClass } from "@/components/ui/button";
import { rulesFor } from "@/lib/site-rules";
import { faNum, money, pct, sizeLabel } from "@/lib/format";
import { TARGET_MONTHLY_LIMIT, TARGET_ROUND_DAYS, targetSizeOf, usdText } from "@/lib/target";
import { PLATFORM } from "@/config/business";
import { NEWS_WINDOW_TEXT } from "@/lib/news";
import { phasesText } from "@/lib/risk-rules";

export const metadata: Metadata = {
  title: "قوانین چالش هدف",
  description: "قوانین چالش هدف گرین کپیتال: هدف ۱۰٪ در دو مرحله، حد ضرر ثابت، ریسک هم‌زمان، مهلت ۹۰ روزه هر مرحله، بدون حد ضرر روزانه و پرداخت یک‌باره جایزه به تتر.",
};

function spread(values: number[], show: (v: number) => string): string {
  if (!values.length) return "—";
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return lo === hi ? show(lo) : `${show(lo)} تا ${show(hi)}`;
}

export default async function TargetRulesPage() {
  const [user, plans, ruleSet] = await Promise.all([getCurrentUser(), listPlans(db, { activeOnly: true, kind: "target" }), getRuleSet(db)]);
  const sizes = plans.map(targetSizeOf);
  const risks = sizes.flatMap((s) => (s.riskPct !== null ? [s.riskPct] : []));
  const stats = [
    ["هدف هر مرحله", spread(sizes.map((s) => s.targetPct), (v) => pct(v))],
    ["حد ضرر ثابت", spread(sizes.map((s) => s.lossPct), (v) => pct(v))],
    ["ریسک هم‌زمان", risks.length ? spread(risks, (v) => pct(v)) : "ندارد"],
    ["مهلت هر مرحله", `${faNum(TARGET_ROUND_DAYS)} روز`],
  ];
  const buyHref = user ? "/dashboard/target" : "/target-challenge#sizes";

  return (
    <>
      <SiteHeader user={user} />
      <main>
        <section className="relative isolate overflow-hidden bg-stage text-on-evergreen">
          <div aria-hidden className="pointer-events-none absolute -top-48 -right-40 -z-10 size-[36rem] rounded-full bg-[radial-gradient(closest-side,rgb(255_196_64/0.13),transparent)]" />
          <div className="mx-auto grid max-w-6xl gap-8 px-4 pt-12 pb-14 sm:px-6 lg:pt-16">
            <RulesKindSwitch current="target" />
            <SectionHeading as="h1" eyebrow="قوانین چالش هدف" title="یک هدف، دو مرحله، یک قانون" tone="stage" className="max-w-3xl">
              مبلغ هدف را انتخاب می‌کنی، در دو مرحله به آن می‌رسی و همان مبلغ را یک بار به تتر می‌گیری. قوانین هر سایز در جدول همین صفحه آمده و در {PLATFORM.name}{" "}
              لحظه‌به‌لحظه کنترل می‌شود؛ حد ضرر روزانه، سقف سود و حداقل روز معامله ندارد.
            </SectionHeading>
            <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {stats.map(([k, v]) => (
                <div key={k} className="glass-dark min-w-0 rounded-2xl px-4 py-3">
                  <dt className="text-xs text-on-evergreen-muted">{k}</dt>
                  <dd className="mt-1 font-display text-lg text-on-evergreen sm:text-xl">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-3">
              <Link href={buyHref} className={buttonClass("mint", "lg", "btn-glow")}>
                خرید چالش هدف
                <ArrowLeft className="size-4" aria-hidden />
              </Link>
              <Link href="/terms#target-rules" className={buttonClass("ghost", "lg", "glass-dark text-on-evergreen hover:bg-white/10 hover:text-on-evergreen")}>
                <FileText className="size-4" aria-hidden />
                متن کامل قوانین و شرایط
              </Link>
            </div>
          </div>
        </section>

        {sizes.length ? (
          <section className="relative isolate overflow-hidden border-b border-line/70 bg-[color-mix(in_oklab,var(--surface-2)_45%,var(--paper))]">
            <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
              <SectionHeading eyebrow="اعداد هر سایز" title="قوانین به دلار، برای هر سایز" className="mb-8">
                همه درصدها نسبت به بالانس اسمی حساب هستند که ۱۰ برابر جایزه است. ریسک هم‌زمان از آخرین بالانس حساب می‌شود؛ عدد جدول برای روز اول است. جایی که معامله روی
                خبر ممنوع است، از {NEWS_WINDOW_TEXT} مهم معاملات باز نمادهای ارز آن خبر خودکار بسته می‌شوند و معامله تازه‌ای باز نمی‌شود.
              </SectionHeading>
              <div className="card table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>جایزه (هدف)</th>
                      <th>بالانس اسمی</th>
                      <th>هزینه</th>
                      <th>هدف هر مرحله</th>
                      <th>حد ضرر ثابت</th>
                      <th>ریسک هم‌زمان</th>
                      <th>معامله روی خبر</th>
                      <th>سقف خرید</th>
                    </tr>
                  </thead>
                  <tbody className="num">
                    {sizes.map((s) => (
                      <tr key={s.id}>
                        <td className="font-semibold whitespace-nowrap" dir="ltr">
                          {usdText(s.prizeCents)}
                        </td>
                        <td className="whitespace-nowrap">{sizeLabel(s.balance)}</td>
                        <td className="whitespace-nowrap">{money(s.priceCents)}</td>
                        <td className="whitespace-nowrap">
                          <span dir="ltr">{usdText(s.prizeCents)}</span>
                          <span className="ms-1.5 text-xs text-muted">({pct(s.targetPct)})</span>
                        </td>
                        <td className="whitespace-nowrap">
                          <span dir="ltr">{usdText(s.lossCents)}</span>
                          <span className="ms-1.5 text-xs text-muted">({pct(s.lossPct)})</span>
                        </td>
                        <td className="whitespace-nowrap">
                          {s.riskCents !== null && s.riskPct !== null ? (
                            <>
                              <span dir="ltr">{usdText(s.riskCents)}</span>
                              <span className="ms-1.5 text-xs text-muted">({pct(s.riskPct)})</span>
                            </>
                          ) : (
                            <span className="text-muted">ندارد</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap">
                          {s.news.length ? (
                            <>
                              ممنوع
                              <span className="block text-xs text-muted">{phasesText(s.news)}</span>
                            </>
                          ) : (
                            <span className="text-muted">آزاد</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap">{s.once ? "یک بار" : `${faNum(TARGET_MONTHLY_LIMIT)} در ۳۰ روز`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        ) : null}

        <section className="relative isolate overflow-hidden bg-paper">
          <div aria-hidden className="glow-spot -top-20 left-[15%] -z-10 size-[32rem]" />
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[20rem_1fr]">
            <div>
              <SectionHeading eyebrow="جزئیات" title="قوانین چالش هدف" />
              <p className="mt-3 text-sm leading-7 text-ink-2">
                قوانین مخصوص چالش هدف و قوانین مشترک همه چالش‌ها. متن رسمی با شماره نسخه <span dir="ltr" className="inline-block">{ruleSet.version}</span> در صفحه{" "}
                <Link href="/terms#target-rules" className="text-brand hover:underline">
                  قوانین و شرایط
                </Link>{" "}
                است؛ نسخه‌ای که هنگام خرید تأیید می‌کنی همراه سفارشت ذخیره می‌شود.
              </p>
            </div>
            <div className="grid gap-8">
              <RuleList items={rulesFor(ruleSet.items, "rules", "target")} className="glass rounded-3xl p-5 sm:p-6" />
              <div>
                <h3 className="font-display text-xl">دریافت جایزه از طریق تیکت</h3>
                <p className="mt-2 leading-8 text-ink-2">
                  پاس شدن هر دو مرحله خودکار است. بعد از مرحله پرداخت، تیکت «دریافت جایزه چالش هدف» را با انتخاب همان حساب ثبت کن؛ پس از احراز هویت، جایزه فقط به کیف پول تتر
                  (USDT، شبکه TRC20 یا BEP20) پرداخت می‌شود.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
