import type { Tournament } from "@/server/db/schema";
import { toTehranInput } from "@/lib/tehran-time";
import { DEFAULT_RULES, isOn, NUMBER_CRITERIA, parseRules, type Criteria, type TournamentRules } from "@/lib/tournament";
import type { TournamentFormValues } from "./tournament-form";

const dollars = (cents: number) => String(Math.round(cents) / 100);

function criteriaValues(prefix: string, c: Criteria, fallback: Criteria, adoptNew: boolean) {
  const out: Record<string, string> = { [`${prefix}.requireClean`]: c.requireClean ? "on" : "" };
  for (const k of NUMBER_CRITERIA) {
    const never = c[k] === null && !c.off.includes(k);
    const v = c[k] ?? fallback[k];
    out[`${prefix}.${k}`] = v === null ? "" : String(v);
    out[`${prefix}.${k}.on`] = isOn(c, k) || (never && adoptNew && v !== null) ? "on" : "";
  }
  return out;
}

export function formValues(
  t: Pick<
    Tournament,
    | "name"
    | "description"
    | "startsAt"
    | "endsAt"
    | "registrationEndsAt"
    | "startingBalance"
    | "leverage"
    | "entryFeeCents"
    | "maxEntries"
    | "jackpotBaseCents"
    | "secondaryBaseCents"
    | "jackpotCarryCents"
    | "secondaryCarryCents"
    | "jackpotFeePct"
    | "secondaryFeePct"
    | "carriedFromId"
    | "rules"
  > | null,
  override: Partial<Record<string, string>> = {},
  adoptNew = false,
): TournamentFormValues {
  const rules: TournamentRules = t ? parseRules(t.rules) : DEFAULT_RULES;
  const f: Record<string, string> = {
    name: t?.name ?? "Trade Jackpot",
    description: t?.description ?? "",
    startsAt: t ? toTehranInput(t.startsAt) : "",
    endsAt: t ? toTehranInput(t.endsAt) : "",
    registrationEndsAt: t?.registrationEndsAt ? toTehranInput(t.registrationEndsAt) : "",
    startingBalance: String(t?.startingBalance ?? 10_000),
    leverage: t?.leverage ?? "1:100",
    entryFee: dollars(t?.entryFeeCents ?? 2_500),
    maxEntries: t?.maxEntries ? String(t.maxEntries) : "",
    jackpotBase: dollars(t?.jackpotBaseCents ?? 1_000_000),
    secondaryBase: dollars(t?.secondaryBaseCents ?? 150_000),
    jackpotCarry: dollars(t?.jackpotCarryCents ?? 0),
    secondaryCarry: dollars(t?.secondaryCarryCents ?? 0),
    jackpotFeePct: String(t?.jackpotFeePct ?? 20),
    secondaryFeePct: String(t?.secondaryFeePct ?? 30),
    carriedFromId: t?.carriedFromId ?? "",
    perksNeedQualification: rules.perksNeedQualification ? "on" : "",
    unqualifiedPolicy: rules.unqualifiedPolicy,
    fraudPolicy: rules.fraudPolicy,
    earlyCount: rules.earlyBonus.count ? String(rules.earlyBonus.count) : "0",
    earlyPlanId: rules.earlyBonus.planId ?? "",
    lossDailyPct: rules.lossLimits.dailyPct === null ? "" : String(rules.lossLimits.dailyPct),
    lossTotalPct: rules.lossLimits.totalPct === null ? "" : String(rules.lossLimits.totalPct),
    retries: String(rules.retries),
    ...criteriaValues("jackpot", rules.jackpot, DEFAULT_RULES.jackpot, adoptNew),
    ...criteriaValues("secondary", rules.secondary, DEFAULT_RULES.secondary, adoptNew),
  };
  for (const [k, v] of Object.entries(override)) if (v !== undefined) f[k] = v;
  return { f, splits: rules.secondarySplits.map(String), perks: rules.secondarySplits.map((_, i) => rules.perks[i] ?? "") };
}
