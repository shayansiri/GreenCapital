import type { Metadata } from "next";
import { db } from "@/server/db";
import { listPlans } from "@/server/services/plans";
import { PageHeader } from "@/components/dashboard/page-header";
import { PlanForm, TargetPlanForm } from "@/components/admin/forms";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { faNum, money, sizeLabel } from "@/lib/format";
import { TARGET_MONTHLY_LIMIT, TARGET_ROUND_DAYS, targetSizeOf, usdText } from "@/lib/target";
import { RISK_PHASES, RISK_PHASE_LABEL, planRiskLimits, riskPctText, type RiskPhase } from "@/lib/risk-rules";
import type { Plan } from "@/server/db/schema";

export const metadata: Metadata = { title: "چالش‌ها و قیمت‌ها" };

function RiskBadges({ plan }: { plan: Plan }) {
  const { floatingRisk, profitCap } = planRiskLimits(plan);
  const where = (phases: RiskPhase[]) => (phases.length < RISK_PHASES.length ? ` (${phases.map((ph) => RISK_PHASE_LABEL[ph]).join("، ")})` : "");
  return (
    <>
      <Badge tone={floatingRisk ? "info" : "neutral"}>
        {floatingRisk ? `ریسک شناور ${riskPctText(floatingRisk.pct)}${where(floatingRisk.phases)}` : "بدون ریسک شناور"}
      </Badge>
      <Badge tone={profitCap ? "info" : "neutral"}>{profitCap ? `سقف سود ${riskPctText(profitCap.pct)}${where(profitCap.phases)}` : "بدون سقف سود"}</Badge>
    </>
  );
}

export default async function AdminPlansPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const [plans, targets] = await Promise.all([listPlans(db), listPlans(db, { kind: "target" })]);
  return (
    <>
      <PageHeader
        title="چالش‌ها و قیمت‌ها"
        description="تغییر قوانین فقط روی خریدهای بعدی اثر دارد؛ هر سفارش نسخه‌ای از قوانین زمان خرید را نگه می‌دارد. ریسک شناور و سقف سود روزانه هر بالانس استثنا هستند و همان لحظه روی حساب‌های فعالش هم اعمال می‌شوند."
      />
      {saved ? <Notice>تغییرات ذخیره شد.</Notice> : null}
      <div className="grid gap-4">
        {plans.filter((p) => p.isActive || p.id !== "27d930fb-8e04-4686-863e-a6d1523925a7").map((p) => (
          <details key={p.id} className="card group">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-3">
                <span className="font-display text-lg">{sizeLabel(p.accountSize)}</span>
                <span className="text-sm text-ink-2">{money(p.priceCents)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <RiskBadges plan={p} />
                {p.isPopular ? <Badge tone="gold">پرطرفدار</Badge> : null}
                <Badge tone={p.isActive ? "good" : "neutral"}>{p.isActive ? "قابل خرید" : "غیرفعال"}</Badge>
                <span className="text-sm text-brand group-open:hidden">ویرایش</span>
              </span>
            </summary>
            <div className="border-t border-line p-5">
              <PlanForm plan={p} />
            </div>
          </details>
        ))}
        <details className="card group border-dashed">
          <summary className="cursor-pointer list-none px-5 py-4 font-semibold text-brand [&::-webkit-details-marker]:hidden">+ افزودن چالش جدید</summary>
          <div className="border-t border-line p-5">
            <PlanForm />
          </div>
        </details>
      </div>

      <section id="target" className="mt-10 scroll-mt-24">
        <h2 className="font-display text-xl">چالش هدف</h2>
        <p className="mt-1 mb-4 text-sm leading-7 text-ink-2">
          جایزه همان هدف ۱۰٪ است و بالانس اسمی ۱۰ برابر جایزه؛ حد ضرر ثابت، ریسک هم‌زمان و مهلت {faNum(TARGET_ROUND_DAYS)} روزه برای همه سایزها یکسان و ثابت‌اند. هر سایز حداکثر{" "}
          {faNum(TARGET_MONTHLY_LIMIT)} بار در ۳۰ روز برای هر نفر فروخته می‌شود. پاس شدن خودکار است و جایزه با تیکت «دریافت جایزه چالش هدف» پس از احراز هویت پرداخت می‌شود.
        </p>
        <div className="grid gap-4">
          {targets.map((p) => {
            const s = targetSizeOf(p);
            return (
              <details key={p.id} className="card group">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-3">
                    <span className="font-display text-lg">جایزه {usdText(s.prizeCents)}</span>
                    <span className="text-sm text-ink-2">
                      {money(p.priceCents)} · بالانس {sizeLabel(p.accountSize)}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">حد ضرر ثابت {usdText(s.lossCents)}</Badge>
                    {p.perUserLimit ? <Badge tone="neutral">{p.perUserLimit === 1 ? "یک بار برای هر نفر" : `حداکثر ${faNum(p.perUserLimit)} بار`}</Badge> : null}
                    {p.isPopular ? <Badge tone="gold">محبوب</Badge> : null}
                    <Badge tone={p.isActive ? "good" : "neutral"}>{p.isActive ? "قابل خرید" : "غیرفعال"}</Badge>
                    <span className="text-sm text-brand group-open:hidden">ویرایش</span>
                  </span>
                </summary>
                <div className="border-t border-line p-5">
                  <TargetPlanForm plan={p} />
                </div>
              </details>
            );
          })}
        </div>
      </section>
    </>
  );
}
