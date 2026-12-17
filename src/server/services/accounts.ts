import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import {
  CHALLENGE_PHASES,
  TARGET_PHASES,
  plans,
  positions,
  tradeOrders,
  tradingAccounts,
  users,
  type AccountStatus,
  type Phase,
  type TradingAccount,
} from "@/server/db/schema";
import { decryptSecret, encryptSecret } from "@/server/crypto";
import { DomainError } from "@/lib/errors";
import { PHASE_LABEL } from "@/lib/labels";
import { PLATFORM, REQUIRE_KYC_FOR_FUNDED } from "@/config/business";
import { logActivity } from "./activity";
import { assertCanIssueReal } from "./account-limits";

export const NEXT_PHASE: Record<Phase, Phase | null> = {
  phase1: "phase2",
  phase2: "funded",
  funded: null,
  demo: null,
  tournament: null,
  target1: "target2",
  target2: null,
};

export const PREVIOUS_PHASE: Record<Phase, Phase | null> = {
  phase1: null,
  phase2: "phase1",
  funded: "phase2",
  demo: null,
  tournament: null,
  target1: null,
  target2: "target1",
};

export async function getAccount(ex: Executor, id: string) {
  const [row] = await ex.select().from(tradingAccounts).where(eq(tradingAccounts.id, id)).limit(1);
  return row ?? null;
}

async function mustGetAccount(ex: Executor, id: string) {
  const account = await getAccount(ex, id);
  if (!account) throw new DomainError("حساب مورد نظر پیدا نشد.");
  return account;
}

export type AccountCredentials = { login?: string; password?: string; server?: string };

function cleanCredentials(c: { login: string; password: string; server?: string }): Required<AccountCredentials> {
  const login = c.login.trim();
  const password = c.password.trim();
  const server = c.server?.trim() || PLATFORM.server;
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(login)) {
    throw new DomainError("نام کاربری (شماره حساب) باید ۳ تا ۴۰ کاراکتر لاتین یا عدد باشد.");
  }
  if (password.length < 4 || password.length > 64) {
    throw new DomainError("رمز عبور حساب باید بین ۴ تا ۶۴ کاراکتر باشد.");
  }
  if (server.length < 2 || server.length > 80) {
    throw new DomainError("نام سرور را وارد کنید.");
  }
  return { login, password, server };
}

export async function assertValidChainLink(ex: Executor, account: TradingAccount) {
  const previous = PREVIOUS_PHASE[account.phase];
  if (!previous) {
    if (account.parentId) throw new DomainError("حساب فاز ۱ نباید به حساب دیگری متصل باشد.");
    return;
  }
  if (!account.parentId) {
    throw new DomainError(`${PHASE_LABEL[account.phase]} باید به حساب ${PHASE_LABEL[previous]} متصل باشد.`);
  }
  const parent = await mustGetAccount(ex, account.parentId);
  const afterPayout = account.phase === "funded" && parent.phase === "funded";
  if (
    (parent.phase !== previous && !afterPayout) ||
    parent.userId !== account.userId ||
    parent.orderId !== account.orderId
  ) {
    throw new DomainError("زنجیره حساب‌ها معتبر نیست.");
  }
  if (afterPayout) {
    if (parent.status !== "closed") throw new DomainError("حساب واقعی قبلی هنوز تسویه نشده است.");
    return;
  }
  if (parent.status !== "passed") {
    throw new DomainError(
      `حساب ${PHASE_LABEL[previous]} (${parent.login ?? "بدون شماره"}) پاس نشده است؛ ${PHASE_LABEL[account.phase]} فقط برای چالش پاس‌شده صادر می‌شود.`,
    );
  }
}

export async function assignCredentials(
  ex: Executor,
  input: { accountId: string; adminId: string } & AccountCredentials,
) {
  const account = await mustGetAccount(ex, input.accountId);
  if (account.status !== "awaiting_credentials") {
    throw new DomainError("برای این حساب قبلاً اطلاعات ورود ثبت شده است.");
  }
  await assertValidChainLink(ex, account);

  if (account.phase === "funded" && REQUIRE_KYC_FOR_FUNDED) {
    const [owner] = await ex.select({ kyc: users.kycStatus }).from(users).where(eq(users.id, account.userId));
    if (owner?.kyc !== "verified") {
      throw new DomainError("پیش از صدور حساب واقعی، احراز هویت معامله‌گر باید تأیید شود.");
    }
  }

  const auto = !input.login?.trim();
  const creds = cleanCredentials({
    login: input.login?.trim() || (await nextAccountLogin(ex)),
    password: input.password?.trim() || randomAccountPassword(),
    server: input.server,
  });
  const [clash] = await ex
    .select({ id: tradingAccounts.id })
    .from(tradingAccounts)
    .where(and(eq(tradingAccounts.login, creds.login), ne(tradingAccounts.id, account.id)))
    .limit(1);
  if (clash) throw new DomainError(`شماره حساب ${creds.login} قبلاً به حساب دیگری داده شده است.`);

  await activate(ex, account, creds);
  await logActivity(ex, {
    actorId: input.adminId,
    action: "account.credentials_assigned",
    entityType: "account",
    entityId: account.id,
    summary: `اطلاعات ورود ${PHASE_LABEL[account.phase]} با شماره ${creds.login}${auto ? " (به ترتیب)" : ""} تخصیص داده شد`,
  });
  return creds;
}

async function activate(ex: Executor, account: TradingAccount, creds: Required<AccountCredentials>) {
  await ex
    .update(tradingAccounts)
    .set({
      login: creds.login,
      passwordEnc: encryptSecret(creds.password),
      server: creds.server,
      status: "active",
      balanceCents: account.startingBalance * 100,
      balanceUpdatedAt: new Date(),
      credentialsAssignedAt: new Date(),
    })
    .where(eq(tradingAccounts.id, account.id));
}

export const FIRST_AUTO_LOGIN = 51_200_001;

export async function nextAccountLogin(ex: Executor): Promise<string> {
  const [{ top }] = await ex
    .select({ top: sql<number | null>`max(cast(${tradingAccounts.login} as integer))` })
    .from(tradingAccounts)
    .where(sql`${tradingAccounts.login} glob '[0-9]*' and ${tradingAccounts.login} not glob '*[^0-9]*'`);
  return String(Math.max(FIRST_AUTO_LOGIN, (top ?? 0) + 1));
}
const PASSWORD_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

export function randomAccountPassword(): string {
  return Array.from({ length: 10 }, () => PASSWORD_CHARS[randomInt(PASSWORD_CHARS.length)]).join("");
}

export async function deliverAutomatically(ex: Executor, accountId: string) {
  const account = await mustGetAccount(ex, accountId);
  if (account.status !== "awaiting_credentials") return account;
  await assertValidChainLink(ex, account);
  const login = await nextAccountLogin(ex);
  const creds = { login, password: randomAccountPassword(), server: PLATFORM.server };
  await activate(ex, account, creds);
  await logActivity(ex, {
    actorId: null,
    action: "account.credentials_auto",
    entityType: "account",
    entityId: account.id,
    summary: `اطلاعات ورود ${PHASE_LABEL[account.phase]} با شماره ${login} خودکار صادر شد`,
  });
  return { ...account, ...creds, status: "active" as const };
}

export async function assertFlat(ex: Executor, accountId: string, when: string) {
  const [open] = await ex
    .select({ id: positions.id })
    .from(positions)
    .where(and(eq(positions.accountId, accountId), eq(positions.status, "open")))
    .limit(1);
  const [pending] = await ex
    .select({ id: tradeOrders.id })
    .from(tradeOrders)
    .where(and(eq(tradeOrders.accountId, accountId), eq(tradeOrders.status, "pending")))
    .limit(1);
  if (open || pending) {
    throw new DomainError(`${when}، معامله‌گر باید همه پوزیشن‌های باز و سفارش‌های در انتظار این حساب را ببندد.`);
  }
}

export async function markPassed(ex: Executor, input: { accountId: string; adminId: string }) {
  const account = await mustGetAccount(ex, input.accountId);
  const next = NEXT_PHASE[account.phase];
  if (!next) throw new DomainError("حساب واقعی مرحله بعدی ندارد.");
  if (account.status !== "active") {
    throw new DomainError("فقط حساب فعال را می‌توان پاس شده اعلام کرد.");
  }
  const [existingChild] = await ex
    .select({ id: tradingAccounts.id })
    .from(tradingAccounts)
    .where(eq(tradingAccounts.parentId, account.id))
    .limit(1);
  if (existingChild) throw new DomainError("برای این حساب قبلاً حساب مرحله بعد صادر شده است.");
  if (next === "funded") await assertCanIssueReal(ex, account.userId);
  await assertFlat(ex, account.id, "پیش از تأیید پاس شدن");

  await ex
    .update(tradingAccounts)
    .set({ status: "passed", passedAt: new Date(), statusNote: null })
    .where(eq(tradingAccounts.id, account.id));

  const [child] = await ex
    .insert(tradingAccounts)
    .values({
      userId: account.userId,
      orderId: account.orderId,
      planId: account.planId,
      parentId: account.id,
      phase: next,
      status: "awaiting_credentials",
      platform: account.platform,
      startingBalance: account.startingBalance,
    })
    .returning();

  await logActivity(ex, {
    actorId: input.adminId,
    action: "account.passed",
    entityType: "account",
    entityId: account.id,
    summary: `حساب ${account.login ?? ""} در ${PHASE_LABEL[account.phase]} پاس شد و ${PHASE_LABEL[next]} برای آن ایجاد شد`,
  });
  return child;
}

export async function markFailed(
  ex: Executor,
  input: { accountId: string; adminId: string; reason: string },
) {
  const account = await mustGetAccount(ex, input.accountId);
  if (account.status !== "active") throw new DomainError("فقط حساب فعال را می‌توان ناموفق اعلام کرد.");
  if (account.phase === "tournament") throw new DomainError("حساب تورنومنت را از صفحه همان تورنومنت با «رد صلاحیت» کنار بگذارید.");
  const reason = input.reason.trim();
  if (reason.length < 3) throw new DomainError("دلیل ناموفق شدن حساب را بنویسید.");
  await ex
    .update(tradingAccounts)
    .set({ status: "failed", failedAt: new Date(), statusNote: reason })
    .where(eq(tradingAccounts.id, account.id));
  await logActivity(ex, {
    actorId: input.adminId,
    action: "account.failed",
    entityType: "account",
    entityId: account.id,
    summary: `حساب ${account.login ?? ""} (${PHASE_LABEL[account.phase]}) ناموفق شد: ${reason}`,
  });
}

export function revealPassword(account: Pick<TradingAccount, "passwordEnc">): string | null {
  if (!account.passwordEnc) return null;
  try {
    return decryptSecret(account.passwordEnc);
  } catch {
    return null;
  }
}

export type AccountWithPlan = TradingAccount & {
  planName: string;
  minTradingDays: number;
  phase1Target: number;
  phase2Target: number;
  maxDailyLoss: number;
  maxTotalLoss: number;
  profitSplit: number;
};

const accountWithPlanColumns = {
  account: tradingAccounts,
  planName: plans.name,
  minTradingDays: plans.minTradingDays,
  phase1Target: plans.phase1Target,
  phase2Target: plans.phase2Target,
  maxDailyLoss: plans.maxDailyLoss,
  maxTotalLoss: plans.maxTotalLoss,
  profitSplit: plans.profitSplit,
};

function flatten(rows: { account: TradingAccount; planName: string; minTradingDays: number; phase1Target: number; phase2Target: number; maxDailyLoss: number; maxTotalLoss: number; profitSplit: number }[]): AccountWithPlan[] {
  return rows.map(({ account, ...rest }) => ({ ...account, ...rest }));
}

export async function listUserAccounts(ex: Executor, userId: string): Promise<AccountWithPlan[]> {
  const rows = await ex
    .select(accountWithPlanColumns)
    .from(tradingAccounts)
    .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
    .where(and(eq(tradingAccounts.userId, userId), inArray(tradingAccounts.phase, CHALLENGE_PHASES)))
    .orderBy(asc(tradingAccounts.createdAt));
  return flatten(rows);
}

export async function listAccounts(
  ex: Executor,
  filter: { status?: AccountStatus; phase?: Phase } = {},
) {
  const conditions = [inArray(tradingAccounts.phase, [...CHALLENGE_PHASES, ...TARGET_PHASES])];
  if (filter.status) conditions.push(eq(tradingAccounts.status, filter.status));
  if (filter.phase) conditions.push(eq(tradingAccounts.phase, filter.phase));
  const rows = await ex
    .select({ ...accountWithPlanColumns, userName: users.name, userEmail: users.email, userKyc: users.kycStatus })
    .from(tradingAccounts)
    .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
    .innerJoin(users, eq(users.id, tradingAccounts.userId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(tradingAccounts.createdAt));
  return rows.map(({ account, userName, userEmail, userKyc, ...rest }) => ({
    ...account,
    ...rest,
    userName,
    userEmail,
    userKyc,
  }));
}

export async function getChain(ex: Executor, orderId: string): Promise<AccountWithPlan[]> {
  const rows = await ex
    .select(accountWithPlanColumns)
    .from(tradingAccounts)
    .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
    .where(eq(tradingAccounts.orderId, orderId))
    .orderBy(asc(tradingAccounts.createdAt));
  const order: Phase[] = ["phase1", "phase2", "funded", "target1", "target2"];
  return flatten(rows).sort((a, b) => order.indexOf(a.phase) - order.indexOf(b.phase));
}

export type Challenge = { orderId: string; planName: string; accountSize: number; accounts: AccountWithPlan[] };

export function groupIntoChallenges(accounts: AccountWithPlan[]): Challenge[] {
  const order: Phase[] = ["phase1", "phase2", "funded", "target1", "target2"];
  const map = new Map<string, Challenge>();
  for (const a of accounts) {
    const c = map.get(a.orderId) ?? {
      orderId: a.orderId,
      planName: a.planName,
      accountSize: a.startingBalance,
      accounts: [],
    };
    c.accounts.push(a);
    map.set(a.orderId, c);
  }
  const list = [...map.values()];
  for (const c of list) c.accounts.sort((a, b) => order.indexOf(a.phase) - order.indexOf(b.phase));
  return list.reverse();
}
