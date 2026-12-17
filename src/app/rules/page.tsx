import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { listPlans } from "@/server/services/plans";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SectionHeading } from "@/components/marketing/section-heading";
import { RuleHighlights } from "@/components/marketing/rule-highlights";
import { buttonClass } from "@/components/ui/button";
import { rulesFor } from "@/lib/site-rules";
import { RuleList } from "@/components/rules/rule-list";
import { RulesKindSwitch } from "@/components/rules/kind-switch";
import { getRuleSet } from "@/server/services/site-rules";
import { phasesText, planRiskLimits, riskPctText, RISK_PHASES } from "@/lib/risk-rules";
import { faNum, money, pct, sizeLabel, usd } from "@/lib/format";
import { PLATFORM } from "@/config/business";
import { NEWS_WINDOW_TEXT } from "@/lib/news";

export const metadata: Metadata = {
  title: "قوانین چالش دو فازی",
  description: "قوانین چالش‌های گرین کپیتال: هدف سود هر فاز، حد ضرر روزانه و کلی، حداکثر سود روزانه، ریسک شناور، روزهای معاملاتی و برداشت سود.",
};

function spread(values: number[], show: (v: number) => string): string {
  if (!values.length) return "—";
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return lo === hi ? show(lo) : `${show(lo)} تا ${show(hi)}`;
}

export default async function RulesPage() {
  const [user, plans, ruleSet] = await Promise.all([getCurrentUser(), listPlans(db, { activeOnly: true }), getRuleSet(db)]);
  const limits = new Map(plans.map((p) => [p.id, planRiskLimits(p)]));
  const capPcts = plans.flatMap((p) => limits.get(p.id)?.profitCap?.pct ?? []);
  const floatingPcts = plans.flatMap((p) => limits.get(p.id)?.floatingRisk?.pct ?? []);
  const limitText = (pcts: number[]) => (pcts.length ? spread(pcts, riskPctText) : "ندارد");
  const startHref = user ? "/dashboard/new-challenge" : "/register";
  const of = (k: "phase1Target" | "phase2Target" | "maxDailyLoss" | "maxTotalLoss") => spread(plans.map((p) => p[k]), (v) => pct(v));
  const stats = [
    ["هدف سود فاز ۱ / ۲", `${of("phase1Target")} / ${of("phase2Target")}`],
    ["حد ضرر روزانه / کلی", `${of("maxDailyLoss")} / ${of("maxTotalLoss")}`],
    ["سقف سود روزانه / ریسک شناور", `${limitText(capPcts)} / ${limitText(floatingPcts)}`],
    ["حداقل روز معاملاتی", `${spread(plans.map((p) => p.minTradingDays), faNum)} روز`],
  ];

  return (
    <>
      <SiteHeader user={user} />
      <main>
        <section className="relative isolate overflow-hidden bg-stage text-on-evergreen">
          <div aria-hidden className="pointer-events-none absolute -top-48 -right-40 -z-10 size-[36rem] rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.14),transparent)]" />
          <div className="mx-auto grid max-w-6xl gap-8 px-4 pt-12 pb-14 sm:px-6 lg:pt-16">
            <RulesKindSwitch current="challenge" />
            <SectionHeading as="h1" eyebrow="قوانین چالش دو فازی" title="قوانین کم، روشن و بدون غافلگیری" tone="stage" className="max-w-3xl">
              قوانین هر سایز حساب در جدول همین صفحه آمده و در پلتفرم {PLATFORM.name} لحظه‌به‌لحظه کنترل می‌شود. پیش از پرداخت هم همین قوانین را می‌بینی و تأیید می‌کنی.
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
              <Link href={startHref} className={buttonClass("mint", "lg", "btn-glow")}>
                خرید چالش
                <ArrowLeft className="size-4" aria-hidden />
              </Link>
              <Link href="/terms#challenge-rules" className={buttonClass("ghost", "lg", "glass-dark text-on-evergreen hover:bg-white/10 hover:text-on-evergreen")}>
                <FileText className="size-4" aria-hidden />
                متن کامل قوانین و شرایط
              </Link>
            </div>
          </div>
        </section>

        <section className="relative isolate overflow-hidden bg-paper">
          <div aria-hidden className="glow-spot -top-20 left-[15%] -z-10 size-[32rem]" />
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <SectionHeading eyebrow="به‌طور خلاصه" title="آنچه باید بدانی" className="mb-9" />
            <RuleHighlights limits={[...limits.values()]} />
          </div>
        </section>

        <section className="relative isolate overflow-hidden border-y border-line/70 bg-[color-mix(in_oklab,var(--surface-2)_45%,var(--paper))]">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <SectionHeading eyebrow="اعداد هر حساب" title="قوانین به دلار، برای هر سایز" className="mb-8">
              هدف‌ها و حدها برای سرمایه اولیه هر حساب حساب شده‌اند. حد ضرر روزانه و سقف سود روزانه هر روز از بالانس ابتدای همان روز و ریسک شناور از آخرین بالانس حساب
              می‌شود؛ عدد جدول برای روز اول است. جایی که معامله روی خبر ممنوع است، از {NEWS_WINDOW_TEXT} مهم معاملات باز نمادهای ارز آن خبر خودکار بسته می‌شوند.
            </SectionHeading>
            <div className="card table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>سایز حساب</th>
                    <th>قیمت</th>
                    <th>هدف فاز ۱</th>
                    <th>هدف فاز ۲</th>
                    <th>حد ضرر روزانه</th>
                    <th>حد ضرر کلی</th>
                    <th>سقف سود روزانه</th>
                    <th>ریسک شناور</th>
                    <th>معامله روی خبر</th>
                    <th>حداقل روز</th>
                    <th>سهم سود</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {plans.map((p) => {
                    const share = (v: number) => (p.accountSize * v) / 100;
                    return (
                      <tr key={p.id}>
                        <td className="font-semibold whitespace-nowrap">{sizeLabel(p.accountSize)}</td>
                        <td className="whitespace-nowrap">{money(p.priceCents)}</td>
                        {[p.phase1Target, p.phase2Target, p.maxDailyLoss, p.maxTotalLoss].map((v, i) => (
                          <td key={i} className="whitespace-nowrap">
                            {usd(share(v))}
                            <span className="ms-1.5 text-xs text-muted">({pct(v)})</span>
                          </td>
                        ))}
                        {[limits.get(p.id)?.profitCap, limits.get(p.id)?.floatingRisk].map((l, i) => (
                          <td key={`r${i}`} className="whitespace-nowrap">
                            {l ? (
                              <>
                                {usd(share(l.pct))}
                                <span className="ms-1.5 text-xs text-muted">({riskPctText(l.pct)})</span>
                                {l.phases.length < RISK_PHASES.length ? <span className="block text-xs text-muted">{phasesText(l.phases)}</span> : null}
                              </>
                            ) : (
                              <span className="text-muted">ندارد</span>
                            )}
                          </td>
                        ))}
                        <td className="whitespace-nowrap">
                          {limits.get(p.id)?.news.length ? (
                            <>
                              ممنوع
                              <span className="block text-xs text-muted">{phasesText(limits.get(p.id)!.news)}</span>
                            </>
                          ) : (
                            <span className="text-muted">آزاد</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap">{faNum(p.minTradingDays)} روز</td>
                        <td>{pct(p.profitSplit, 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="relative isolate overflow-hidden bg-paper">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[20rem_1fr]">
            <div>
              <SectionHeading eyebrow="جزئیات" title="قوانین چالش دو فازی" />
              <p className="mt-3 text-sm leading-7 text-ink-2">
                قوانین مشترک همه چالش‌ها و قوانین مخصوص چالش دو فازی. متن رسمی با شماره نسخه <span dir="ltr" className="inline-block">{ruleSet.version}</span> در صفحه{" "}
                <Link href="/terms#challenge-rules" className="text-brand hover:underline">
                  قوانین و شرایط
                </Link>{" "}
                است؛ نسخه‌ای که هنگام خرید تأیید می‌کنی همراه سفارشت ذخیره می‌شود.
              </p>
            </div>
            <div className="grid gap-8">
              <RuleList items={rulesFor(ruleSet.items, "rules", "challenge")} className="glass rounded-3xl p-5 sm:p-6" />
              <div>
                <h3 className="font-display text-xl">درخواست‌ها از طریق تیکت</h3>
                <p className="mt-2 leading-8 text-ink-2">
                  اعلام پاس شدن فاز ۱ و فاز ۲، احراز هویت و برداشت سود فقط با تیکت در داشبورد و با انتخاب شماره حساب انجام می‌شود. سود فقط به کیف پول تتر (USDT، شبکه TRC20 یا BEP20) پرداخت می‌شود.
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
