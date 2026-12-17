import { and, count, eq, gt, inArray, ne, notInArray, or } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { orders, plans, tradingAccounts } from "@/server/db/schema";
import { MAX_CHALLENGE_ACCOUNTS, MAX_REAL_ACCOUNTS } from "@/config/business";
import { DomainError } from "@/lib/errors";
import { faNum } from "@/lib/format";
import { TOURNAMENT_PLAN_ID } from "./tournament-accounts";


const LIVE = ["awaiting_credentials", "active"] as const;
const PAYING_MS = 2 * 60 * 60_000;
const PAYING_CRYPTO_MS = 24 * 60 * 60_000;

export async function accountCounts(ex: Executor, userId: string, now = new Date()) {
  const live = (phases: ("phase1" | "phase2" | "funded")[]) =>
    ex
      .select({ n: count() })
      .from(tradingAccounts)
      .where(and(eq(tradingAccounts.userId, userId), inArray(tradingAccounts.phase, phases), inArray(tradingAccounts.status, [...LIVE])));
  const [[challenges], [real], [paying]] = await Promise.all([
    live(["phase1", "phase2"]),
    live(["funded"]),
    ex
      .select({ n: count() })
      .from(orders)
      .where(
        and(
          eq(orders.userId, userId),
          eq(orders.status, "pending"),
          ne(orders.planId, TOURNAMENT_PLAN_ID),
          notInArray(orders.planId, ex.select({ id: plans.id }).from(plans).where(eq(plans.kind, "target"))),
          or(
            and(ne(orders.paymentMethod, "nowpayments"), gt(orders.createdAt, new Date(+now - PAYING_MS))),
            and(eq(orders.paymentMethod, "nowpayments"), gt(orders.createdAt, new Date(+now - PAYING_CRYPTO_MS))),
          ),
        ),
      ),
  ]);
  return { challenges: challenges.n, real: real.n, paying: paying.n };
}

export async function challengeLimitReason(ex: Executor, userId: string, now = new Date()): Promise<string | null> {
  const c = await accountCounts(ex, userId, now);
  if (c.challenges + c.paying < MAX_CHALLENGE_ACCOUNTS) return null;
  const held = `${faNum(c.challenges)} حساب چالش فعال${c.paying ? ` و ${faNum(c.paying)} پرداخت در جریان` : ""}`;
  return `هر نفر حداکثر ${faNum(MAX_CHALLENGE_ACCOUNTS)} حساب چالش فعال (فاز ۱ و فاز ۲) می‌تواند داشته باشد و شما ${held} دارید. پس از پاس شدن فاز ۲ یا ناموفق شدن یکی از آن‌ها می‌توانید چالش جدید بخرید.`;
}

export async function assertCanBuyChallenge(ex: Executor, userId: string, now = new Date()) {
  const reason = await challengeLimitReason(ex, userId, now);
  if (reason) throw new DomainError(reason);
}

export async function realLimitReason(ex: Executor, userId: string): Promise<string | null> {
  const { real } = await accountCounts(ex, userId);
  return real < MAX_REAL_ACCOUNTS
    ? null
    : `هر نفر حداکثر ${faNum(MAX_REAL_ACCOUNTS)} حساب واقعی فعال می‌تواند داشته باشد و ${faNum(real)} حساب واقعی فعال وجود دارد؛ پس از پایان یکی از آن‌ها، حساب واقعی بعدی صادر می‌شود`;
}

export async function assertCanIssueReal(ex: Executor, userId: string) {
  const reason = await realLimitReason(ex, userId);
  if (reason) throw new DomainError(`${reason}.`);
}
