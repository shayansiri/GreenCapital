import type { Metadata } from "next";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { listPlans } from "@/server/services/plans";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { RULE_SCOPE_LABEL, rulesOfScope } from "@/lib/site-rules";
import { RuleList } from "@/components/rules/rule-list";
import { getRuleSet } from "@/server/services/site-rules";
import { faNum, money, pct, sizeLabel } from "@/lib/format";
import { TARGET_MONTHLY_LIMIT, TARGET_ROUND_DAYS, targetSizeOf, usdText } from "@/lib/target";
import { parseRiskPhases, phasesText, type RiskPhase } from "@/lib/risk-rules";

function newsCell(phases: RiskPhase[]) {
  return phases.length ? `ممنوع ${phasesText(phases)}` : "آزاد";
}

export const metadata: Metadata = { title: "قوانین و شرایط" };

const SECTIONS = [
  { id: "common-rules", label: "قوانین مشترک همه چالش‌ها" },
  { id: "challenge-rules", label: "چالش‌های دو فازی" },
  { id: "target-rules", label: RULE_SCOPE_LABEL.target },
] as const;

export default async function TermsPage() {
  const [user, plans, targetPlans, ruleSet] = await Promise.all([
    getCurrentUser(),
    listPlans(db, { activeOnly: true }),
    listPlans(db, { activeOnly: true, kind: "target" }),
    getRuleSet(db),
  ]);
  const sizes = targetPlans.map(targetSizeOf);
  const common = rulesOfScope(ruleSet.items, "all");
  return (
    <>
      <SiteHeader user={user} />
      <main className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
        <p className="eyebrow mb-2 text-brand">
          نسخه <span dir="ltr" className="inline-block">{ruleSet.version}</span>
        </p>
        <h1 className="font-display text-4xl">قوانین و شرایط چالش</h1>
        <p className="mt-4 max-w-2xl leading-8 text-ink-2">
          با خرید چالش، این قوانین را می‌پذیرید: قوانین مشترک و قوانین همان نوع چالشی که می‌خرید. نسخه‌ای که هنگام خرید تأیید کرده‌اید همراه سفارش شما ذخیره می‌شود و تغییرات
          بعدی روی چالش خریداری‌شده اثری ندارد.
        </p>
        <nav aria-label="بخش‌های قوانین" className="mt-6 flex flex-wrap gap-2">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm text-ink-2 transition hover:border-brand hover:text-brand">
              {s.label}
            </a>
          ))}
        </nav>

        {common.length ? (
          <section id="common-rules" className="scroll-mt-24">
            <h2 className="mt-12 mb-4 font-display text-2xl">قوانین مشترک همه چالش‌ها</h2>
            <RuleList items={common} />
          </section>
        ) : null}

        <section id="challenge-rules" className="scroll-mt-24">
          <h2 className="mt-14 mb-2 font-display text-2xl">چالش‌های دو فازی</h2>
          <p className="mb-5 text-sm leading-7 text-muted">فاز ۱، فاز ۲ و حساب واقعی با تقسیم سود.</p>
          <h3 className="mb-3 font-semibold">اعداد هر چالش</h3>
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
                  <th>معامله روی خبر</th>
                  <th>حداقل روز</th>
                  <th>سهم سود</th>
                </tr>
              </thead>
              <tbody className="num">
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td className="font-semibold">{sizeLabel(p.accountSize)}</td>
                    <td>{money(p.priceCents)}</td>
                    <td>{pct(p.phase1Target)}</td>
                    <td>{pct(p.phase2Target)}</td>
                    <td>{pct(p.maxDailyLoss)}</td>
                    <td>{pct(p.maxTotalLoss)}</td>
                    <td className="text-xs">{newsCell(parseRiskPhases(p.newsPhases))}</td>
                    <td>{faNum(p.minTradingDays)} روز</td>
                    <td>{pct(p.profitSplit, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-6">
            <RuleList items={rulesOfScope(ruleSet.items, "challenge")} />
          </div>
          <h3 className="mt-8 mb-2 font-semibold">درخواست‌ها از طریق تیکت</h3>
          <p className="leading-8 text-ink-2">
            اعلام پاس شدن فاز ۱، اعلام پاس شدن فاز ۲ و دریافت حساب واقعی، احراز هویت و برداشت سود فقط از طریق تیکت در داشبورد و با انتخاب شماره حساب مربوط انجام می‌شود. در هر درخواست فقط حساب‌هایی قابل انتخاب‌اند که شرایط آن درخواست را دارند.
          </p>
        </section>

        <section id="target-rules" className="scroll-mt-24">
          <h2 className="mt-14 mb-2 font-display text-2xl">{RULE_SCOPE_LABEL.target}</h2>
          <p className="mb-5 text-sm leading-7 text-muted">
            دو مرحله با یک هدف؛ جایزه همان هدف است و یک بار پرداخت می‌شود. هر مرحله {faNum(TARGET_ROUND_DAYS)} روز مهلت دارد و هر سایز حداکثر {faNum(TARGET_MONTHLY_LIMIT)} بار در ۳۰
            روز خریده می‌شود.
          </p>
          {sizes.length ? (
            <>
              <h3 className="mb-3 font-semibold">اعداد هر سایز</h3>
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
                    </tr>
                  </thead>
                  <tbody className="num">
                    {sizes.map((s) => (
                      <tr key={s.id}>
                        <td className="font-semibold" dir="ltr">
                          {usdText(s.prizeCents)}
                        </td>
                        <td>{sizeLabel(s.balance)}</td>
                        <td>{money(s.priceCents)}</td>
                        <td>{pct(s.targetPct)}</td>
                        <td>{pct(s.lossPct)}</td>
                        <td>{s.riskPct !== null ? pct(s.riskPct) : "ندارد"}</td>
                        <td className="text-xs">{newsCell(s.news)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
          <div className="mt-6">
            <RuleList items={rulesOfScope(ruleSet.items, "target")} />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
