import type { RulesSnapshot } from "./rules";
import { faNum } from "./format";
import { parseRiskPhases, TARGET_RISK_PHASES, type RiskPhase } from "./risk-rules";
import { newsRuleRow } from "./news";


export const TARGET_ROUND_DAYS = 90;
export const TARGET_MONTHLY_LIMIT = 5;
export const TARGET_BALANCE_MULTIPLE = 10;

export const isTargetPhase = (phase: string): phase is "target1" | "target2" => phase === "target1" || phase === "target2";

export function targetPrizeCents(startingBalance: number, rules: string | Partial<RulesSnapshot> | null | undefined): number {
  let r: Partial<RulesSnapshot> | null = null;
  if (typeof rules === "string") {
    try {
      r = JSON.parse(rules) as RulesSnapshot;
    } catch {
      r = null;
    }
  } else r = rules ?? null;
  const pct = r?.phase2Target ?? 10;
  return Math.round(startingBalance * pct);
}

export const targetRoundEndsAt = (assignedAt: Date | number) => +assignedAt + TARGET_ROUND_DAYS * 86_400_000;

export type TargetSize = {
  id: string;
  name: string;
  balance: number;
  prizeCents: number;
  lossCents: number;
  riskCents: number | null;
  priceCents: number;
  targetPct: number;
  lossPct: number;
  riskPct: number | null;
  popular: boolean;
  once: boolean;
  news: RiskPhase[];
};

type TargetPlanFields = {
  id: string;
  name: string;
  accountSize: number;
  priceCents: number;
  phase2Target: number;
  maxTotalLoss: number;
  floatingRiskEnabled: boolean;
  floatingRiskPct: number;
  isPopular: boolean;
  perUserLimit: number | null;
  newsPhases: string;
};

export function targetSizeOf(p: TargetPlanFields): TargetSize {
  return {
    id: p.id,
    name: p.name,
    balance: p.accountSize,
    prizeCents: targetPrizeCents(p.accountSize, { phase2Target: p.phase2Target }),
    lossCents: Math.round(p.accountSize * p.maxTotalLoss),
    riskCents: p.floatingRiskEnabled ? Math.round(p.accountSize * p.floatingRiskPct) : null,
    priceCents: p.priceCents,
    targetPct: p.phase2Target,
    lossPct: p.maxTotalLoss,
    riskPct: p.floatingRiskEnabled ? p.floatingRiskPct : null,
    popular: p.isPopular,
    once: p.perUserLimit === 1,
    news: parseRiskPhases(p.newsPhases).filter((ph) => (TARGET_RISK_PHASES as readonly string[]).includes(ph)),
  };
}

export function usdText(cents: number): string {
  const d = cents / 100;
  return `$${d.toLocaleString("en-US", { maximumFractionDigits: Number.isInteger(d) ? 0 : 2, minimumFractionDigits: Number.isInteger(d) ? 0 : 2 })}`;
}

export const shortUsd = (cents: number) => (cents >= 100_000 && cents % 100_000 === 0 ? `$${cents / 100_000}K` : usdText(cents));

const ltr = (t: string) => `\u2066${t}\u2069`;

export function targetRuleRows(s: TargetSize): { label: string; value: string; detail: string }[] {
  const pct = (v: number) => `${faNum(v, 2)}٪`;
  const usd = (cents: number) => ltr(usdText(cents));
  return [
    { label: "جایزه", value: usdText(s.prizeCents), detail: "پس از رسیدن به هدف در هر دو مرحله، یک بار و به تتر" },
    {
      label: "هدف هر مرحله",
      value: pct(s.targetPct),
      detail: `رسیدن اکوییتی به ${usd(s.balance * 100 + s.prizeCents)}؛ همان لحظه معاملات بسته و مرحله پاس می‌شود`,
    },
    { label: "حد ضرر ثابت", value: pct(s.lossPct), detail: `اکوییتی نباید به ${usd(s.balance * 100 - s.lossCents)} برسد؛ با سود بالا نمی‌رود` },
    ...(s.riskPct !== null && s.riskCents !== null
      ? [
          {
            label: "ریسک هم‌زمان",
            value: pct(s.riskPct),
            detail: `ضرر شناور معاملات باز از آخرین بالانس؛ روز اول ${usd(s.riskCents)}. رسیدن به آن فقط پوزیشن‌ها را می‌بندد`,
          },
        ]
      : []),
    { label: "حد ضرر روزانه", value: "ندارد", detail: "بدون قانون ثبات و بدون حداقل روز معامله" },
    { label: "مهلت هر مرحله", value: `${faNum(TARGET_ROUND_DAYS)} روز`, detail: "از صدور حساب؛ بعد از آن، مرحله بدون پاس بسته می‌شود" },
    newsRuleRow(s.news),
    { label: "هج و کپی‌ترید", value: "ممنوع", detail: "بین حساب‌های خودتان یا با دیگران" },
    {
      label: "سقف خرید",
      value: s.once ? "یک بار" : `${faNum(TARGET_MONTHLY_LIMIT)} در ۳۰ روز`,
      detail: s.once ? "چالش آشنایی برای هر نفر فقط یک بار" : "برای هر سایز، برای هر نفر",
    },
  ];
}
