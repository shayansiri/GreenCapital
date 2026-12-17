import { faNum, pct, usd } from "./format";
import { phasesText, riskPctText, type PlanRiskLimits } from "./risk-rules";
import { newsRuleRow } from "./news";

export type RulesSnapshot = {
  planName: string;
  accountSize: number;
  phase1Target: number;
  phase2Target: number;
  maxDailyLoss: number;
  maxTotalLoss: number;
  minTradingDays: number;
  leverage: string;
  profitSplit: number;
  platform: string;
};

type PlanLike = RulesSnapshot & { name?: string };

export function snapshotFromPlan(plan: Omit<PlanLike, "planName"> & { name: string }): RulesSnapshot {
  return {
    planName: plan.name,
    accountSize: plan.accountSize,
    phase1Target: plan.phase1Target,
    phase2Target: plan.phase2Target,
    maxDailyLoss: plan.maxDailyLoss,
    maxTotalLoss: plan.maxTotalLoss,
    minTradingDays: plan.minTradingDays,
    leverage: plan.leverage,
    profitSplit: plan.profitSplit,
    platform: plan.platform,
  };
}

export type RuleRow = { label: string; value: string; detail: string };

export function ruleRows(r: Omit<RulesSnapshot, "planName">, risk: PlanRiskLimits): RuleRow[] {
  const size = r.accountSize;
  const cap = risk.profitCap;
  const floating = risk.floatingRisk;
  return [
    {
      label: "هدف سود فاز ۱",
      value: pct(r.phase1Target, 1),
      detail: `رسیدن بالانس به ${usd(size * (1 + r.phase1Target / 100))}`,
    },
    {
      label: "هدف سود فاز ۲",
      value: pct(r.phase2Target, 1),
      detail: `رسیدن بالانس به ${usd(size * (1 + r.phase2Target / 100))}`,
    },
    {
      label: "حداکثر ضرر روزانه",
      value: pct(r.maxDailyLoss, 1),
      detail: `از بالانس پایان روز قبل؛ روز اول حداکثر ${usd((size * r.maxDailyLoss) / 100)}`,
    },
    ...(cap
      ? [
          {
            label: "حداکثر سود روزانه",
            value: riskPctText(cap.pct),
            detail: `از بالانس ابتدای روز، ${phasesText(cap.phases)}؛ با رسیدن به آن همه معاملات بسته و سود بیشتر کسر می‌شود`,
          },
        ]
      : []),
    {
      label: "حداکثر ضرر کلی",
      value: pct(r.maxTotalLoss, 1),
      detail: `اکوییتی نباید از ${usd(size * (1 - r.maxTotalLoss / 100))} پایین‌تر برود`,
    },
    ...(floating
      ? [
          {
            label: "ریسک شناور",
            value: riskPctText(floating.pct),
            detail: `ضرر شناور معاملات باز از آخرین بالانس، ${phasesText(floating.phases)}؛ روز اول حداکثر ${usd((size * floating.pct) / 100)}. با رسیدن به آن ${floating.action === "fail" ? "همه پوزیشن‌ها بسته و حساب ناموفق می‌شود" : "همه پوزیشن‌های باز بسته می‌شوند"}`,
          },
        ]
      : []),
    {
      label: "حداقل روزهای معاملاتی",
      value: `${faNum(r.minTradingDays)} روز`,
      detail: "در هر فاز؛ محدودیت زمانی برای پایان فاز وجود ندارد",
    },
    newsRuleRow(risk.news),
    { label: "اهرم", value: r.leverage, detail: "فارکس؛ فلزات تا ۱:۳۰، شاخص‌ها و کالاها تا ۱:۲۰" },
    {
      label: "سهم معامله‌گر از سود",
      value: pct(r.profitSplit, 0),
      detail: "در حساب واقعی، از هر برداشت",
    },
  ];
}
