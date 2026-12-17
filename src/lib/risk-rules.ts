import { faNum } from "./format";


export const RISK_PHASES = ["phase1", "phase2", "funded"] as const;
export const TARGET_RISK_PHASES = ["target1", "target2"] as const;
export type RiskPhase = (typeof RISK_PHASES)[number] | (typeof TARGET_RISK_PHASES)[number];
const KNOWN_PHASES: readonly RiskPhase[] = [...RISK_PHASES, ...TARGET_RISK_PHASES];
export const RISK_PHASE_LABEL: Record<RiskPhase, string> = { phase1: "فاز ۱", phase2: "فاز ۲", funded: "حساب واقعی", target1: "مرحله چالش", target2: "مرحله پرداخت" };

export const FLOATING_ACTIONS = ["close", "fail"] as const;
export type FloatingRiskAction = (typeof FLOATING_ACTIONS)[number];
export const FLOATING_ACTION_LABEL: Record<FloatingRiskAction, string> = {
  close: "همه پوزیشن‌های باز بسته می‌شوند",
  fail: "همه پوزیشن‌ها بسته و حساب ناموفق می‌شود",
};

export const RISK_PCT_MIN = 0.1;
export const RISK_PCT_MAX = 50;
export const DEFAULT_RISK_PCT = 2;

export const parseRiskPhases = (text: string | null | undefined): RiskPhase[] => {
  const listed = (text ?? "").split(",");
  return KNOWN_PHASES.filter((p) => listed.includes(p));
};
export const joinRiskPhases = (phases: readonly string[]): string => KNOWN_PHASES.filter((p) => phases.includes(p)).join(",");

export type PlanRiskFields = {
  profitCapEnabled: boolean;
  profitCapPct: number;
  profitCapPhases: string;
  floatingRiskEnabled: boolean;
  floatingRiskPct: number;
  floatingRiskPhases: string;
  floatingRiskAction: FloatingRiskAction;
  newsPhases: string;
};

export type PlanRiskLimits = {
  profitCap: { pct: number; phases: RiskPhase[] } | null;
  floatingRisk: { pct: number; phases: RiskPhase[]; action: FloatingRiskAction } | null;
  news: RiskPhase[];
};

export function planRiskLimits(p: PlanRiskFields): PlanRiskLimits {
  const cap = parseRiskPhases(p.profitCapPhases);
  const floating = parseRiskPhases(p.floatingRiskPhases);
  return {
    profitCap: p.profitCapEnabled && cap.length ? { pct: p.profitCapPct, phases: cap } : null,
    floatingRisk: p.floatingRiskEnabled && floating.length ? { pct: p.floatingRiskPct, phases: floating, action: p.floatingRiskAction === "fail" ? "fail" : "close" } : null,
    news: parseRiskPhases(p.newsPhases),
  };
}

export function limitPct(limit: { pct: number; phases: RiskPhase[] } | null, phase: string): number | null {
  return limit && limit.phases.includes(phase as RiskPhase) ? limit.pct : null;
}

export function phasesText(phases: readonly RiskPhase[]): string {
  if (TARGET_RISK_PHASES.every((p) => phases.includes(p)) && phases.length === TARGET_RISK_PHASES.length) return "در هر دو مرحله";
  const names = KNOWN_PHASES.filter((p) => phases.includes(p)).map((p) => RISK_PHASE_LABEL[p]);
  if (RISK_PHASES.every((p) => phases.includes(p)) && names.length === RISK_PHASES.length) return "در همه مراحل (فاز ۱، فاز ۲ و حساب واقعی)";
  if (names.length === 1) return `فقط در ${names[0]}`;
  return `در ${names.slice(0, -1).join("، ")} و ${names.at(-1)}`;
}

export const riskPctText = (pct: number) => `${faNum(pct, 2)}٪`;
