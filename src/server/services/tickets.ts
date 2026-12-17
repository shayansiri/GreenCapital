import { and, asc, desc, eq, inArray, max, min, ne, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import {
  attachments,
  CHALLENGE_PHASES,
  TARGET_PHASES,
  orders,
  plans,
  positions,
  ticketMessages,
  tickets,
  tradeOrders,
  tradingAccounts,
  users,
  type KycStatus,
  type Ticket,
  type TicketStatus,
  type TicketType,
  type TradingAccount,
} from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { faDate, faId, faNum, money } from "@/lib/format";
import { PHASE_LABEL, TICKET_TYPE_LABEL } from "@/lib/labels";
import { FIRST_PAYOUT_DAYS, MAX_REAL_ACCOUNTS, PAYOUT_CYCLE_DAYS, PAYOUT_METHODS, payoutMethodInfo } from "@/config/business";
import { storeFiles, validateFiles } from "@/server/storage";
import { assertFlat, assignCredentials, deliverAutomatically, markFailed, markPassed, type AccountCredentials } from "./accounts";
import { getSiteSettings } from "./site-settings";
import { logActivity } from "./activity";
import { CERTIFICATE_FOR, CERTIFICATE_LABEL, getCertificateForTicket, parseAmount } from "./certificates";
import { withdrawalShare } from "@/lib/payouts";
import type { RulesSnapshot } from "@/lib/rules";
import { dayKeyOf } from "@/lib/trading/math";
import { targetPrizeCents } from "@/lib/target";
import { tradingConfig } from "@/server/trading/config";

export const OPEN_STATUSES: TicketStatus[] = ["open", "in_review"];

export const ACCOUNT_TICKET_TYPES: TicketType[] = ["phase1_passed", "phase2_passed", "withdrawal", "kyc", "target_prize"];

type AccountLike = Pick<TradingAccount, "phase" | "status" | "login">;

export function accountMatchesTicketType(type: TicketType, a: AccountLike, kyc: KycStatus): boolean {
  switch (type) {
    case "phase1_passed":
      return a.phase === "phase1" && a.status === "active";
    case "phase2_passed":
      return a.phase === "phase2" && a.status === "active";
    case "withdrawal":
      return a.phase === "funded" && a.status === "active";
    case "kyc":
      return (
        kyc !== "verified" &&
        ((a.phase === "phase2" && a.status === "passed") || (a.phase === "funded" && a.status !== "failed") || (a.phase === "target2" && a.status === "passed"))
      );
    case "target_prize":
      return a.phase === "target2" && a.status === "passed";
    case "general":
      return a.login != null;
  }
}

export type AccountOption = {
  id: string;
  login: string | null;
  phase: TradingAccount["phase"];
  status: TradingAccount["status"];
  planName: string;
  startingBalance: number;
  balanceCents: number | null;
  profitSplit: number;
  blockedReason?: string;
  passInfo?: string;
  prizeCents?: number;
};

const pct = (n: number) => `${faNum(Math.round(n * 100) / 100, 2)}٪`;

export async function ticketAccountOptions(
  ex: Executor,
  userId: string,
  now = new Date(),
): Promise<Record<TicketType, AccountOption[]>> {
  const [owner] = await ex.select({ kyc: users.kycStatus }).from(users).where(eq(users.id, userId));
  if (!owner) throw new DomainError("کاربر پیدا نشد.");

  const accounts = await ex
    .select({
      id: tradingAccounts.id,
      orderId: tradingAccounts.orderId,
      login: tradingAccounts.login,
      phase: tradingAccounts.phase,
      status: tradingAccounts.status,
      startingBalance: tradingAccounts.startingBalance,
      balanceCents: tradingAccounts.balanceCents,
      planName: plans.name,
      profitSplit: plans.profitSplit,
      rules: orders.rulesSnapshot,
    })
    .from(tradingAccounts)
    .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
    .innerJoin(orders, eq(orders.id, tradingAccounts.orderId))
    .where(and(eq(tradingAccounts.userId, userId), inArray(tradingAccounts.phase, [...CHALLENGE_PHASES, ...TARGET_PHASES])))
    .orderBy(asc(tradingAccounts.createdAt));

  const liveIds = accounts.filter((a) => a.status === "active").map((a) => a.id);
  const [traded, pendingOrders] = liveIds.length
    ? await Promise.all([
        ex.select({ accountId: positions.accountId, openTime: positions.openTime, status: positions.status }).from(positions).where(inArray(positions.accountId, liveIds)),
        ex.select({ accountId: tradeOrders.accountId }).from(tradeOrders).where(and(inArray(tradeOrders.accountId, liveIds), eq(tradeOrders.status, "pending"))),
      ])
    : [[], []];
  const days = new Map<string, Set<string>>();
  const stillOpen = new Set(pendingOrders.map((o) => o.accountId));
  for (const p of traded) {
    (days.get(p.accountId) ?? days.set(p.accountId, new Set()).get(p.accountId)!).add(dayKeyOf(+p.openTime, tradingConfig.tradingDayTimeZone));
    if (p.status === "open") stillOpen.add(p.accountId);
  }
  const openReason = (when: string) => `پیش از ${when}، پوزیشن‌ها و سفارش‌های باز این حساب را ببندید`;

  const passCheck = (a: (typeof accounts)[number]): { blocked?: string; info?: string } => {
    let r: Partial<RulesSnapshot> = {};
    try {
      r = JSON.parse(a.rules) as RulesSnapshot;
    } catch {
    }
    const target = (a.phase === "phase1" ? r.phase1Target : r.phase2Target) ?? 0;
    const minDays = r.minTradingDays ?? 0;
    const startCents = a.startingBalance * 100;
    const balance = a.balanceCents ?? startCents;
    const gain = ((balance - startCents) / startCents) * 100;
    const tradedDays = days.get(a.id)?.size ?? 0;
    const missing: string[] = [];
    if (balance < Math.round(startCents * (1 + target / 100))) missing.push(`سود ${pct(gain)} از ${pct(target)}`);
    if (tradedDays < minDays) missing.push(`${faNum(tradedDays)} از ${faNum(minDays)} روز معاملاتی`);
    if (missing.length) return { blocked: `هنوز به هدف نرسیده: ${missing.join("، ")}` };
    if (stillOpen.has(a.id)) return { blocked: openReason("اعلام پاس شدن") };
    return { info: `سود ${pct(gain)} (هدف ${pct(target)}) و ${faNum(tradedDays)} روز معاملاتی (حداقل ${faNum(minDays)})` };
  };

  const open = await ex
    .select({ type: tickets.type, accountId: tickets.accountId, number: tickets.number })
    .from(tickets)
    .where(and(eq(tickets.userId, userId), inArray(tickets.status, OPEN_STATUSES)));

  const openKyc = open.find((t) => t.type === "kyc");

  const fundedIds = accounts.filter((a) => a.phase === "funded").map((a) => a.id);
  const [firstTrades, requests] = fundedIds.length
    ? await Promise.all([
        ex
          .select({ accountId: positions.accountId, first: min(positions.openTime) })
          .from(positions)
          .where(inArray(positions.accountId, fundedIds))
          .groupBy(positions.accountId),
        ex
          .select({ accountId: tickets.accountId, status: tickets.status, createdAt: tickets.createdAt })
          .from(tickets)
          .where(and(eq(tickets.type, "withdrawal"), inArray(tickets.status, ["approved", ...OPEN_STATUSES]), inArray(tickets.accountId, fundedIds))),
      ])
    : [[], []];
  const payoutWait = (orderId: string): string | undefined => {
    const ids = new Set(accounts.filter((a) => a.phase === "funded" && a.orderId === orderId).map((a) => a.id));
    const mine = requests.filter((r) => r.accountId && ids.has(r.accountId));
    if (mine.some((r) => r.status === "approved")) {
      const from = Math.max(...mine.map((r) => +r.createdAt)) + PAYOUT_CYCLE_DAYS * 86_400_000;
      return from > +now ? `برداشت بعدی از ${faDate(new Date(from))} ممکن است (پس از اولین برداشت، هر ${faNum(PAYOUT_CYCLE_DAYS)} روز یک بار)` : undefined;
    }
    const times = firstTrades.filter((f) => ids.has(f.accountId) && f.first).map((f) => +f.first!);
    if (!times.length) return `اولین برداشت ${faNum(FIRST_PAYOUT_DAYS)} روز پس از اولین معامله در حساب واقعی ممکن است`;
    const from = Math.min(...times) + FIRST_PAYOUT_DAYS * 86_400_000;
    return from > +now ? `اولین برداشت از ${faDate(new Date(from))} ممکن است (${faNum(FIRST_PAYOUT_DAYS)} روز پس از اولین معامله)` : undefined;
  };
  const payoutBlock = (a: (typeof accounts)[number]): string | undefined => {
    const wait = payoutWait(a.orderId);
    if (wait) return wait;
    const share = withdrawalShare(a);
    if (share && share.shareCents <= 0) return "این حساب در حال حاضر سودی برای برداشت ندارد";
    if (stillOpen.has(a.id)) return openReason("ثبت برداشت");
    return undefined;
  };

  const realLimit = accounts.filter((a) => a.phase === "funded" && (a.status === "active" || a.status === "awaiting_credentials")).length >= MAX_REAL_ACCOUNTS;

  const passedRounds = accounts.filter((a) => a.phase === "target2" && a.status === "passed").map((a) => a.id);
  const prizeAsked = passedRounds.length
    ? new Set(
        (
          await ex
            .select({ accountId: tickets.accountId })
            .from(tickets)
            .where(and(eq(tickets.type, "target_prize"), inArray(tickets.status, ["approved", ...OPEN_STATUSES]), inArray(tickets.accountId, passedRounds)))
        ).map((t) => t.accountId),
      )
    : new Set<string | null>();

  const result = {} as Record<TicketType, AccountOption[]>;
  for (const type of ["phase1_passed", "phase2_passed", "withdrawal", "kyc", "general", "target_prize"] as TicketType[]) {
    result[type] = accounts
      .filter((a) => accountMatchesTicketType(type, a, owner.kyc) && !(type === "target_prize" && prizeAsked.has(a.id) && !open.some((t) => t.type === type && t.accountId === a.id)))
      .map(({ rules: _rules, ...a }) => {
        let blockedReason: string | undefined;
        let passInfo: string | undefined;
        if (type === "kyc" && openKyc) {
          blockedReason = `درخواست احراز هویت شما (تیکت ${faId(openKyc.number)}) در حال بررسی است`;
        } else if (type !== "general") {
          const pending = open.find((t) => t.type === type && t.accountId === a.id);
          if (pending) blockedReason = `تیکت ${faId(pending.number)} برای این حساب در حال بررسی است`;
          else if (type === "withdrawal") blockedReason = payoutBlock({ ...a, rules: _rules });
          else if (type === "target_prize" && owner.kyc !== "verified")
            blockedReason = "پیش از دریافت جایزه، احراز هویت را با تیکت «احراز هویت» انجام دهید";
          else if (type === "phase1_passed" || type === "phase2_passed") {
            const c = passCheck({ ...a, rules: _rules });
            blockedReason =
              type === "phase2_passed" && realLimit
                ? `شما ${faNum(MAX_REAL_ACCOUNTS)} حساب واقعی فعال دارید (سقف هر نفر)؛ پس از پایان یکی از آن‌ها می‌توانید پاس شدن این حساب را اعلام کنید`
                : c.blocked;
            passInfo = c.info;
          }
        }
        const prizeCents = type === "target_prize" ? targetPrizeCents(a.startingBalance, _rules) : undefined;
        return { ...a, blockedReason, passInfo, prizeCents };
      });
  }
  return result;
}

async function nextTicketNumber(ex: Executor) {
  const [row] = await ex.select({ n: max(tickets.number) }).from(tickets);
  return (row?.n ?? 1000) + 1;
}

export type CreateTicketInput = {
  userId: string;
  type: TicketType;
  accountId?: string | null;
  subject?: string;
  body: string;
  confirmedAmountCents?: number | null;
  confirmProfit?: boolean;
  payoutMethod?: string | null;
  payoutAddress?: string | null;
  files?: File[];
};

export async function createTicket(ex: Executor, input: CreateTicketInput) {
  const body = input.body.trim();
  const files = input.files ?? [];
  validateFiles(files);

  let account: AccountOption | undefined;
  if (ACCOUNT_TICKET_TYPES.includes(input.type) || input.accountId) {
    if (!input.accountId) throw new DomainError("حساب مربوط به درخواست را از فهرست انتخاب کنید.");
    const options = await ticketAccountOptions(ex, input.userId);
    account = options[input.type].find((o) => o.id === input.accountId);
    if (!account) {
      throw new DomainError("این حساب برای این نوع درخواست قابل انتخاب نیست.");
    }
    if (account.blockedReason) throw new DomainError(account.blockedReason + ".");
  }

  let subject = (input.subject ?? "").trim();
  if (input.type === "general") {
    if (subject.length < 3) throw new DomainError("موضوع تیکت را بنویسید.");
    if (body.length < 5) throw new DomainError("متن پیام را بنویسید.");
  } else {
    subject = `${TICKET_TYPE_LABEL[input.type]} – حساب ${account?.login ?? PHASE_LABEL[account!.phase]}`;
  }
  if (body.length > 5000) throw new DomainError("متن پیام طولانی‌تر از حد مجاز است.");

  let amountCents: number | null = null;
  let payoutMethod: string | null = null;
  let payoutAddress: string | null = null;
  if (input.type === "target_prize") {
    amountCents = account?.prizeCents ?? null;
    if (!amountCents) throw new DomainError("مبلغ جایزه این حساب مشخص نیست؛ از طریق تیکت پشتیبانی عمومی بپرسید.");
  }
  if (input.type === "withdrawal" || input.type === "target_prize") {
    if (input.type === "withdrawal") {
      const s = account ? withdrawalShare(account) : null;
      if (!s) throw new DomainError("سود این حساب هنوز مشخص نیست؛ از طریق تیکت پشتیبانی عمومی بپرسید.");
      if (s.profitCents <= 0 || s.shareCents <= 0) throw new DomainError("این حساب در حال حاضر سودی برای برداشت ندارد.");
      if (!input.confirmProfit) throw new DomainError("میزان سود خود را بررسی و تأیید کنید.");
      if (input.confirmedAmountCents !== s.shareCents) {
        throw new DomainError(`سود حساب از زمان باز شدن این صفحه تغییر کرده و اکنون سهم شما ${money(s.shareCents)} است؛ صفحه را دوباره باز کنید و مبلغ جدید را تأیید کنید.`);
      }
      amountCents = s.shareCents;
    }
    const method = PAYOUT_METHODS.find((m) => m.id === input.payoutMethod);
    if (!method) throw new DomainError("شبکه کیف پول تتر را انتخاب کنید.");
    payoutMethod = method.id;
    payoutAddress = (input.payoutAddress ?? "").trim();
    if (!method.pattern.test(payoutAddress)) {
      throw new DomainError(`${method.addressLabel} درست نیست؛ آدرس را از کیف پول کپی کنید (${method.placeholder}).`);
    }
  }
  if (input.type === "kyc" && files.length === 0) {
    throw new DomainError("تصویر کارت ملی یا پاسپورت را پیوست کنید.");
  }

  const stored = await storeFiles(files);

  return ex.transaction(async (tx) => {
    const number = await nextTicketNumber(tx);
    const [ticket] = await tx
      .insert(tickets)
      .values({
        number,
        userId: input.userId,
        accountId: account?.id ?? null,
        type: input.type,
        subject,
        amountCents,
        requestedAmountCents: amountCents,
        payoutMethod,
        payoutAddress,
      })
      .returning();
    const [message] = await tx
      .insert(ticketMessages)
      .values({
        ticketId: ticket.id,
        authorId: input.userId,
        body: body || "—",
      })
      .returning();
    if (stored.length) {
      await tx.insert(attachments).values(
        stored.map((f) => ({ ...f, ticketId: ticket.id, messageId: message.id, uploaderId: input.userId })),
      );
    }
    if (input.type === "kyc") {
      await tx.update(users).set({ kycStatus: "pending" }).where(eq(users.id, input.userId));
    }
    await logActivity(tx, {
      actorId: input.userId,
      action: "ticket.created",
      entityType: "ticket",
      entityId: ticket.id,
      summary: `تیکت ${faId(number)}: ${subject}`,
    });
    return ticket;
  });
}

async function mustGetTicket(ex: Executor, ticketId: string) {
  const [t] = await ex.select().from(tickets).where(eq(tickets.id, ticketId)).limit(1);
  if (!t) throw new DomainError("تیکت پیدا نشد.");
  return t;
}

function assertOpen(t: Ticket) {
  if (!OPEN_STATUSES.includes(t.status)) throw new DomainError("این تیکت بسته شده است.");
}

async function systemMessage(ex: Executor, ticketId: string, authorId: string, body: string) {
  await ex.insert(ticketMessages).values({ ticketId, authorId, body, kind: "system" });
}

export async function addMessage(
  ex: Executor,
  input: { ticketId: string; authorId: string; body: string; files?: File[]; asAdmin: boolean },
) {
  const t = await mustGetTicket(ex, input.ticketId);
  if (!input.asAdmin && t.userId !== input.authorId) throw new DomainError("تیکت پیدا نشد.");
  assertOpen(t);
  const body = input.body.trim();
  const files = input.files ?? [];
  if (body.length < 2 && files.length === 0) throw new DomainError("متن پیام را بنویسید.");
  if (body.length > 5000) throw new DomainError("متن پیام طولانی‌تر از حد مجاز است.");
  const stored = await storeFiles(files);
  await ex.transaction(async (tx) => {
    const [message] = await tx
      .insert(ticketMessages)
      .values({ ticketId: t.id, authorId: input.authorId, body: body || "—" })
      .returning();
    if (stored.length) {
      await tx.insert(attachments).values(
        stored.map((f) => ({ ...f, ticketId: t.id, messageId: message.id, uploaderId: input.authorId })),
      );
    }
    await tx
      .update(tickets)
      .set({ updatedAt: new Date(), status: input.asAdmin && t.status === "open" ? "in_review" : t.status })
      .where(eq(tickets.id, t.id));
  });
}

export type ApproveInput = {
  ticketId: string;
  adminId: string;
  note?: string;
  credentials?: AccountCredentials | null;
  approvedAmount?: string;
};

export async function approveTicket(ex: Executor, input: ApproveInput) {
  const approvedCents = input.approvedAmount?.trim() ? parseAmount(input.approvedAmount) : null;
  return ex.transaction(async (tx) => {
    const t = await mustGetTicket(tx, input.ticketId);
    assertOpen(t);
    const note = input.note?.trim() ?? "";
    const lines: string[] = [];
    const paidCents = t.type === "withdrawal" || t.type === "target_prize" ? (approvedCents ?? t.amountCents ?? 0) : null;

    if (t.type === "phase1_passed" || t.type === "phase2_passed") {
      const [account] = await tx.select().from(tradingAccounts).where(eq(tradingAccounts.id, t.accountId!));
      if (!account) throw new DomainError("حساب این تیکت پیدا نشد.");
      let child: TradingAccount | undefined;
      if (account.status === "active") {
        child = await markPassed(tx, { accountId: account.id, adminId: input.adminId });
      } else if (account.status === "passed") {
        [child] = await tx.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, account.id));
      } else {
        throw new DomainError("این حساب ناموفق شده است و نمی‌توان آن را پاس شده اعلام کرد.");
      }
      lines.push(`حساب ${account.login} در ${PHASE_LABEL[account.phase]} پاس شد. تبریک!`);
      if (child && input.credentials) {
        const given = await assignCredentials(tx, { accountId: child.id, adminId: input.adminId, ...input.credentials });
        lines.push(`${PHASE_LABEL[child.phase]} شما با شماره ${given.login} صادر شد و اطلاعات ورود آن در داشبورد نمایش داده می‌شود.`);
      } else if (child) {
        lines.push(
          child.phase === "funded"
            ? "حساب واقعی شما پس از تأیید احراز هویت صادر می‌شود. اگر هنوز مدارک را نفرستاده‌اید، تیکت احراز هویت ثبت کنید."
            : `اطلاعات ورود ${PHASE_LABEL[child.phase]} به‌زودی در داشبورد شما قرار می‌گیرد.`,
        );
      }
    } else if (t.type === "withdrawal") {
      const [account] = await tx.select().from(tradingAccounts).where(eq(tradingAccounts.id, t.accountId!));
      if (!account || account.status !== "active") throw new DomainError("حساب واقعی این درخواست فعال نیست.");
      await assertFlat(tx, account.id, "پیش از پرداخت سود");
      if (!paidCents || paidCents <= 0) throw new DomainError("سود تأییدشده برای برداشت را وارد کنید.");
      const asked = t.requestedAmountCents ?? t.amountCents;
      lines.push(
        asked === paidCents
          ? `درخواست برداشت ${money(paidCents)} تأیید و پرداخت شد.`
          : `سود تأییدشده برای برداشت ${money(paidCents)} است (سهمی که شما تأیید کرده بودید ${money(asked ?? 0)} بود)؛ همین مبلغ پرداخت شد.`,
      );
      const { delivery } = await getSiteSettings(tx);
      if (delivery.afterPayout === "new_account") {
        await tx
          .update(tradingAccounts)
          .set({ status: "closed", statusNote: `تسویه با برداشت سود (تیکت ${faId(t.number)})؛ حساب واقعی بعدی جایگزین آن شد.` })
          .where(eq(tradingAccounts.id, account.id));
        const [next] = await tx
          .insert(tradingAccounts)
          .values({
            userId: account.userId,
            orderId: account.orderId,
            planId: account.planId,
            parentId: account.id,
            phase: "funded",
            status: "awaiting_credentials",
            platform: account.platform,
            startingBalance: account.startingBalance,
          })
          .returning();
        const issued = await deliverAutomatically(tx, next.id);
        lines.push(`حساب ${account.login} تسویه و بسته شد و حساب واقعی جدید شما با شماره ${issued.login} صادر شد؛ اطلاعات ورود آن در داشبورد نمایش داده می‌شود.`);
      } else if (account.balanceCents != null && account.balanceCents > account.startingBalance * 100) {
        await tx
          .update(tradingAccounts)
          .set({ balanceCents: account.startingBalance * 100, balanceUpdatedAt: new Date() })
          .where(eq(tradingAccounts.id, account.id));
        lines.push(`حساب ${account.login} با بالانس اولیه ${money(account.startingBalance * 100)} ادامه می‌دهد.`);
      }
    } else if (t.type === "target_prize") {
      const [account] = await tx.select().from(tradingAccounts).where(eq(tradingAccounts.id, t.accountId!));
      if (!account || account.phase !== "target2" || account.status !== "passed") throw new DomainError("مرحله پرداخت این درخواست پاس‌شده نیست.");
      if (!paidCents || paidCents <= 0) throw new DomainError("مبلغ جایزه را وارد کنید.");
      const [owner] = await tx.select({ kyc: users.kycStatus }).from(users).where(eq(users.id, t.userId));
      if (owner?.kyc !== "verified") throw new DomainError("احراز هویت این معامله‌گر تأیید نشده است؛ جایزه پس از احراز هویت پرداخت می‌شود.");
      await tx
        .update(tradingAccounts)
        .set({ status: "closed", statusNote: `جایزه ${money(paidCents)} پرداخت شد (تیکت ${faId(t.number)}).` })
        .where(eq(tradingAccounts.id, account.id));
      lines.push(`جایزه چالش هدف شما، ${money(paidCents)}، تأیید و به کیف پول تترتان پرداخت شد. تبریک!`);
    } else if (t.type === "kyc") {
      await tx.update(users).set({ kycStatus: "verified" }).where(eq(users.id, t.userId));
      lines.push("احراز هویت شما تأیید شد.");
    } else {
      throw new DomainError("تیکت پشتیبانی عمومی تأیید ندارد؛ پاسخ دهید یا آن را ببندید.");
    }

    const certificateKind = CERTIFICATE_FOR[t.type];
    if (certificateKind) {
      lines.push(`${CERTIFICATE_LABEL[certificateKind]} شما آماده صدور است: نام خود را به انگلیسی در همین تیکت بنویسید تا صادر شود.`);
    }
    if (note) lines.push(note);
    await systemMessage(tx, t.id, input.adminId, lines.join("\n"));
    await tx
      .update(tickets)
      .set({ status: "approved", resolvedAt: new Date(), resolvedById: input.adminId, updatedAt: new Date(), ...(paidCents !== null ? { amountCents: paidCents } : {}) })
      .where(eq(tickets.id, t.id));
    await logActivity(tx, {
      actorId: input.adminId,
      action: "ticket.approved",
      entityType: "ticket",
      entityId: t.id,
      summary: `تیکت ${faId(t.number)} (${TICKET_TYPE_LABEL[t.type]}) تأیید شد`,
    });
  });
}

export async function rejectTicket(
  ex: Executor,
  input: { ticketId: string; adminId: string; reason: string; failAccount?: boolean },
) {
  const reason = input.reason.trim();
  if (reason.length < 3) throw new DomainError("دلیل رد درخواست را بنویسید.");
  return ex.transaction(async (tx) => {
    const t = await mustGetTicket(tx, input.ticketId);
    assertOpen(t);
    if (t.type === "general") throw new DomainError("تیکت عمومی را با پاسخ یا بستن مدیریت کنید.");

    if (input.failAccount && (t.type === "phase1_passed" || t.type === "phase2_passed")) {
      await markFailed(tx, { accountId: t.accountId!, adminId: input.adminId, reason });
    }
    if (t.type === "kyc") {
      await tx.update(users).set({ kycStatus: "rejected" }).where(eq(users.id, t.userId));
    }
    await systemMessage(tx, t.id, input.adminId, `درخواست رد شد.\nدلیل: ${reason}`);
    await tx
      .update(tickets)
      .set({ status: "rejected", resolvedAt: new Date(), resolvedById: input.adminId, updatedAt: new Date() })
      .where(eq(tickets.id, t.id));
    await logActivity(tx, {
      actorId: input.adminId,
      action: "ticket.rejected",
      entityType: "ticket",
      entityId: t.id,
      summary: `تیکت ${faId(t.number)} (${TICKET_TYPE_LABEL[t.type]}) رد شد`,
    });
  });
}

export async function closeTicket(ex: Executor, input: { ticketId: string; actorId: string; asAdmin: boolean }) {
  const t = await mustGetTicket(ex, input.ticketId);
  if (!input.asAdmin && t.userId !== input.actorId) throw new DomainError("تیکت پیدا نشد.");
  assertOpen(t);
  if (t.type === "kyc") {
    await ex.update(users).set({ kycStatus: "none" }).where(and(eq(users.id, t.userId), eq(users.kycStatus, "pending")));
  }
  await ex
    .update(tickets)
    .set({ status: "closed", resolvedAt: new Date(), resolvedById: input.actorId, updatedAt: new Date() })
    .where(eq(tickets.id, t.id));
}

const ticketListColumns = {
  ticket: tickets,
  accountLogin: tradingAccounts.login,
  accountPhase: tradingAccounts.phase,
  userName: users.name,
  userEmail: users.email,
};

export async function listTickets(
  ex: Executor,
  filter: { userId?: string; status?: TicketStatus | "active"; type?: TicketType } = {},
) {
  const conditions = [];
  if (filter.userId) conditions.push(eq(tickets.userId, filter.userId));
  if (filter.status === "active") conditions.push(inArray(tickets.status, OPEN_STATUSES));
  else if (filter.status) conditions.push(eq(tickets.status, filter.status));
  if (filter.type) conditions.push(eq(tickets.type, filter.type));
  const rows = await ex
    .select(ticketListColumns)
    .from(tickets)
    .leftJoin(tradingAccounts, eq(tradingAccounts.id, tickets.accountId))
    .innerJoin(users, eq(users.id, tickets.userId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(
      sql`case when ${tickets.status} in ('open','in_review') then 0 else 1 end`,
      desc(tickets.updatedAt),
    );
  return rows.map(({ ticket, ...rest }) => ({ ...ticket, ...rest }));
}

export async function getTicketDetail(ex: Executor, ticketId: string) {
  const [row] = await ex
    .select({ ticket: tickets, user: { id: users.id, name: users.name, email: users.email, kycStatus: users.kycStatus } })
    .from(tickets)
    .innerJoin(users, eq(users.id, tickets.userId))
    .where(eq(tickets.id, ticketId))
    .limit(1);
  if (!row) return null;

  const account = row.ticket.accountId
    ? (
        await ex
          .select({ account: tradingAccounts, planName: plans.name, profitSplit: plans.profitSplit })
          .from(tradingAccounts)
          .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
          .where(eq(tradingAccounts.id, row.ticket.accountId))
      ).map(({ account, ...rest }) => ({ ...account, ...rest }))[0] ?? null
    : null;

  const nextAccount = account
    ? ((await ex.select().from(tradingAccounts).where(eq(tradingAccounts.parentId, account.id)))[0] ?? null)
    : null;

  const messages = await ex
    .select({
      id: ticketMessages.id,
      body: ticketMessages.body,
      kind: ticketMessages.kind,
      createdAt: ticketMessages.createdAt,
      authorId: ticketMessages.authorId,
      authorName: users.name,
      authorRole: users.role,
    })
    .from(ticketMessages)
    .leftJoin(users, eq(users.id, ticketMessages.authorId))
    .where(eq(ticketMessages.ticketId, ticketId))
    .orderBy(asc(ticketMessages.createdAt));

  const files = await ex
    .select({
      id: attachments.id,
      messageId: attachments.messageId,
      fileName: attachments.fileName,
      mimeType: attachments.mimeType,
      size: attachments.size,
    })
    .from(attachments)
    .where(eq(attachments.ticketId, ticketId));

  const certificate = await getCertificateForTicket(ex, ticketId);

  return { ...row.ticket, user: row.user, account, nextAccount, messages, files, certificate };
}

export function describeWithdrawal(t: Pick<Ticket, "amountCents" | "requestedAmountCents" | "payoutMethod" | "payoutAddress">) {
  const method = payoutMethodInfo(t.payoutMethod);
  return {
    amount: t.amountCents != null ? money(t.amountCents) : "—",
    requested: t.requestedAmountCents != null && t.requestedAmountCents !== t.amountCents ? money(t.requestedAmountCents) : null,
    method: method?.label ?? "—",
    addressLabel: method?.addressLabel ?? "آدرس",
    address: t.payoutAddress ?? "—",
  };
}

