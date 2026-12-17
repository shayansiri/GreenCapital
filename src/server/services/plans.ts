import { and, asc, eq, ne, notInArray, or } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "@/server/db";
import { plans, type PlanKind } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { FLOATING_ACTIONS, RISK_PCT_MAX, RISK_PCT_MIN, RISK_PHASES, TARGET_RISK_PHASES, joinRiskPhases, riskPctText } from "@/lib/risk-rules";
import { DEMO_PLAN_ID } from "./demo";
import { TOURNAMENT_PLAN_ID } from "./tournament-accounts";

export const HIDDEN_PLAN_IDS = [DEMO_PLAN_ID, TOURNAMENT_PLAN_ID];
const RETIRED_CHALLENGE_SIZES = [100_000, 200_000];

export async function listPlans(ex: Executor, opts: { activeOnly?: boolean; kind?: PlanKind | "all" } = {}) {
  const kind = opts.kind ?? "challenge";
  return ex
    .select()
    .from(plans)
    .where(
      and(
        notInArray(plans.id, HIDDEN_PLAN_IDS),
        or(ne(plans.kind, "challenge"), notInArray(plans.accountSize, RETIRED_CHALLENGE_SIZES)),
        opts.activeOnly ? eq(plans.isActive, true) : undefined,
        kind === "all" ? undefined : eq(plans.kind, kind),
      ),
    )
    .orderBy(asc(plans.sortOrder), asc(plans.accountSize));
}

export async function getPlan(ex: Executor, id: string) {
  const [plan] = await ex.select().from(plans).where(eq(plans.id, id)).limit(1);
  return plan ?? null;
}

const pctField = z.coerce.number().min(0.1, "درصد معتبر وارد کنید").max(100, "درصد معتبر وارد کنید");
const riskPct = (name: string) =>
  z.coerce
    .number({ message: `درصد ${name} را وارد کنید` })
    .min(RISK_PCT_MIN, `درصد ${name} باید بین ${riskPctText(RISK_PCT_MIN)} و ${riskPctText(RISK_PCT_MAX)} باشد`)
    .max(RISK_PCT_MAX, `درصد ${name} باید بین ${riskPctText(RISK_PCT_MIN)} و ${riskPctText(RISK_PCT_MAX)} باشد`);

export const planInputSchema = z.object({
  name: z.string().trim().min(2, "نام چالش را وارد کنید").max(80),
  accountSize: z.coerce.number().int("سایز حساب باید عدد صحیح باشد").min(1000, "حداقل سایز حساب ۱۰۰۰ دلار است"),
  price: z.coerce.number().min(1, "قیمت را وارد کنید"),
  phase1Target: pctField,
  phase2Target: pctField,
  maxDailyLoss: pctField,
  maxTotalLoss: pctField,
  minTradingDays: z.coerce.number().int().min(0).max(60),
  leverage: z.string().trim().regex(/^1:\d{1,4}$/, "اهرم را به شکل 1:100 وارد کنید"),
  profitSplit: z.coerce.number().int().min(1).max(100),
  platform: z.string().trim().min(2).max(40),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean(),
  isPopular: z.boolean(),
  profitCapEnabled: z.boolean().default(true),
  profitCapPct: riskPct("سقف سود روزانه").default(2),
  profitCapPhases: z.array(z.enum(RISK_PHASES)).default([...RISK_PHASES]),
  floatingRiskEnabled: z.boolean().default(true),
  floatingRiskPct: riskPct("ریسک شناور").default(2),
  floatingRiskPhases: z.array(z.enum(RISK_PHASES)).default([...RISK_PHASES]),
  floatingRiskAction: z.enum(FLOATING_ACTIONS).default("close"),
  newsPhases: z.array(z.enum(RISK_PHASES)).default(["funded"]),
});

export type PlanInput = z.infer<typeof planInputSchema>;

function toRow(input: PlanInput) {
  const { price, profitCapPhases, floatingRiskPhases, newsPhases, ...rest } = input;
  return {
    ...rest,
    priceCents: Math.round(price * 100),
    profitCapPhases: joinRiskPhases(profitCapPhases),
    floatingRiskPhases: joinRiskPhases(floatingRiskPhases),
    newsPhases: joinRiskPhases(newsPhases),
  };
}

export async function savePlan(ex: Executor, id: string | null, raw: unknown) {
  const parsed = planInputSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "اطلاعات چالش معتبر نیست.");
  if (RETIRED_CHALLENGE_SIZES.includes(parsed.data.accountSize)) {
    throw new DomainError("این اندازه حساب برای پلن چالش قابل انتخاب نیست");
  }
  if (parsed.data.maxDailyLoss > parsed.data.maxTotalLoss) {
    throw new DomainError("حد ضرر روزانه نمی‌تواند از حد ضرر کلی بیشتر باشد.");
  }
  if (parsed.data.profitCapEnabled && !parsed.data.profitCapPhases.length) {
    throw new DomainError("برای سقف سود روزانه دست‌کم یکی از مراحل (فاز ۱، فاز ۲ یا حساب واقعی) را انتخاب کنید، یا آن را غیرفعال کنید.");
  }
  if (parsed.data.floatingRiskEnabled && !parsed.data.floatingRiskPhases.length) {
    throw new DomainError("برای ریسک شناور دست‌کم یکی از مراحل (فاز ۱، فاز ۲ یا حساب واقعی) را انتخاب کنید، یا آن را غیرفعال کنید.");
  }
  const row = toRow(parsed.data);
  if (id) {
    const existing = await getPlan(ex, id);
    if (!existing) throw new DomainError("چالش پیدا نشد.");
    if (existing.kind !== "challenge") throw new DomainError("این یک چالش هدف است؛ از بخش چالش هدف ویرایشش کنید.");
    await ex.update(plans).set(row).where(eq(plans.id, id));
    return id;
  }
  const [created] = await ex.insert(plans).values(row).returning({ id: plans.id });
  return created.id;
}

export const targetPlanInputSchema = z.object({
  name: z.string().trim().min(2, "نام را وارد کنید").max(80),
  price: z.coerce.number().min(1, "قیمت را وارد کنید"),
  perUserLimit: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int("عدد صحیح وارد کنید").min(1, "حداقل ۱ بار").max(100).nullable()),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean(),
  isPopular: z.boolean(),
  newsPhases: z.array(z.enum(TARGET_RISK_PHASES)).default([...TARGET_RISK_PHASES]),
});

export async function saveTargetPlan(ex: Executor, id: string, raw: unknown) {
  const parsed = targetPlanInputSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "اطلاعات چالش هدف معتبر نیست.");
  const existing = await getPlan(ex, id);
  if (!existing || existing.kind !== "target") throw new DomainError("چالش هدف پیدا نشد.");
  const { price, newsPhases, ...rest } = parsed.data;
  await ex.update(plans).set({ ...rest, priceCents: Math.round(price * 100), newsPhases: joinRiskPhases(newsPhases) }).where(eq(plans.id, id));
  return id;
}
