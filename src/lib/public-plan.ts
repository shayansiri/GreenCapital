import type { Plan } from "@/server/db/schema";
import { planRiskLimits, type PlanRiskLimits } from "./risk-rules";

export type PublicPlan = Pick<
  Plan,
  | "id"
  | "name"
  | "accountSize"
  | "priceCents"
  | "phase1Target"
  | "phase2Target"
  | "maxDailyLoss"
  | "maxTotalLoss"
  | "minTradingDays"
  | "leverage"
  | "profitSplit"
  | "platform"
  | "isPopular"
  | "kind"
> & {
  risk: PlanRiskLimits;
};

export function toPublicPlan(p: Plan): PublicPlan {
  return {
    id: p.id,
    name: p.name,
    accountSize: p.accountSize,
    priceCents: p.priceCents,
    phase1Target: p.phase1Target,
    phase2Target: p.phase2Target,
    maxDailyLoss: p.maxDailyLoss,
    maxTotalLoss: p.maxTotalLoss,
    minTradingDays: p.minTradingDays,
    leverage: p.leverage,
    profitSplit: p.profitSplit,
    platform: p.platform,
    isPopular: p.isPopular,
    kind: p.kind,
    risk: planRiskLimits(p),
  };
}

export function splitLabel(plans: Pick<Plan, "profitSplit">[]): string {
  if (!plans.length) return "۸۰٪";
  const splits = plans.map((p) => p.profitSplit);
  const max = Math.max(...splits);
  const text = `${max.toLocaleString("fa-IR")}٪`;
  return Math.min(...splits) === max ? text : `تا ${text}`;
}
