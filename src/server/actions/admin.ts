"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/session";
import { assignCredentials, markFailed, markPassed } from "@/server/services/accounts";
import { addMessage, approveTicket, closeTicket, rejectTicket } from "@/server/services/tickets";
import { saveCertificate } from "@/server/services/certificates";
import { runFraudScan, setFraudAlertStatus } from "@/server/services/fraud";
import { eq } from "drizzle-orm";
import { FRAUD_STATUSES, tradingAccounts, type FraudStatus } from "@/server/db/schema";
import { savePlan, saveTargetPlan } from "@/server/services/plans";
import { passTargetRound } from "@/server/services/target";
import { isTargetPhase } from "@/lib/target";
import { setKycStatus } from "@/server/services/users";
import { accountsToDelete, banUser, deleteTradingAccounts, unbanUser } from "@/server/services/moderation";
import { leaderCall } from "@/server/cluster/forward";
import { createDiscountCode, deleteDiscountCode, setDiscountActive, updateDiscountCode } from "@/server/services/discounts";
import { adminResetLink } from "@/server/services/password-reset";
import { getSiteSettings, rateFrom, saveSiteSettings, type SettingsInput } from "@/server/services/site-settings";
import { refreshDollarRate } from "@/server/services/dollar-rate";
import { tetraminatorTest } from "@/server/tetraminator";
import { nowpaymentsTest } from "@/server/nowpayments";
import { decryptSecret } from "@/server/crypto";
import { siteOrigin } from "@/server/request";
import type { SettingsChange } from "@/server/trading/settings";
import { filesFromForm } from "@/server/storage";
import { toAsciiDigits } from "@/lib/format";
import { DomainError } from "@/lib/errors";
import { INSTRUMENTS } from "@/lib/trading/instruments";
import { PLATFORM } from "@/config/business";
import { guard, str, type ActionState } from "./state";

function done(message: string): ActionState {
  revalidatePath("/", "layout");
  return { ok: true, message };
}

async function decideThenGo(target: string, fn: () => Promise<void>): Promise<ActionState> {
  const result = await guard(fn);
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect(target);
}

function safeAdminPath(value: string, fallback: string) {
  return value.startsWith("/admin") && !value.startsWith("//") ? value : fallback;
}

function typedCredentials(fd: FormData) {
  if (str(fd, "credMode") !== "manual") return {};
  const login = toAsciiDigits(str(fd, "login")).trim();
  if (!login) throw new DomainError("شماره حساب را وارد کنید یا شماره‌دهی خودکار را انتخاب کنید.");
  return { login, password: str(fd, "password") };
}

export async function assignCredentialsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const back = safeAdminPath(str(fd, "returnTo"), "/admin/credentials");
  let login = "";
  const result = await guard(async () => {
    ({ login } = await assignCredentials(db, { accountId: str(fd, "accountId"), adminId: admin.id, ...typedCredentials(fd) }));
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect(`${back}?assigned=${encodeURIComponent(login)}`);
}

export async function markPassedAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const accountId = str(fd, "accountId");
  return decideThenGo(`/admin/accounts/${accountId}?done=passed`, async () => {
    const [account] = await db.select({ phase: tradingAccounts.phase }).from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).limit(1);
    if (account && isTargetPhase(account.phase)) await db.transaction((tx) => passTargetRound(tx, accountId, admin.id));
    else await db.transaction((tx) => markPassed(tx, { accountId, adminId: admin.id }));
  });
}

export async function markFailedAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const accountId = str(fd, "accountId");
  return decideThenGo(`/admin/accounts/${accountId}?done=failed`, () =>
    markFailed(db, { accountId, adminId: admin.id, reason: str(fd, "reason") }),
  );
}

export async function approveTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const ticketId = str(fd, "ticketId");
  return decideThenGo(`/admin/tickets/${ticketId}?done=approved`, async () => {
    await approveTicket(db, {
      ticketId,
      adminId: admin.id,
      note: str(fd, "note"),
      credentials: fd.get("issueNow") === "on" ? typedCredentials(fd) : null,
      approvedAmount: fd.has("approvedAmount") ? str(fd, "approvedAmount") : undefined,
    });
  });
}

export async function saveCertificateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  return guard(async () => {
    const cert = await saveCertificate(db, {
      ticketId: str(fd, "ticketId"),
      adminId: admin.id,
      holderName: str(fd, "certName"),
      issuedOn: str(fd, "certDate"),
    });
    return done(cert.version > 1 ? "گواهی به‌روز شد." : "گواهی صادر شد و در تیکت معامله‌گر نمایش داده می‌شود.");
  });
}

export async function rejectTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const ticketId = str(fd, "ticketId");
  return decideThenGo(`/admin/tickets/${ticketId}?done=rejected`, () =>
    rejectTicket(db, {
      ticketId,
      adminId: admin.id,
      reason: str(fd, "reason"),
      failAccount: fd.get("failAccount") === "on",
    }),
  );
}

export async function adminReplyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  return guard(async () => {
    await addMessage(db, {
      ticketId: str(fd, "ticketId"),
      authorId: admin.id,
      body: str(fd, "body"),
      files: filesFromForm(fd),
      asAdmin: true,
    });
    return done("پاسخ ارسال شد.");
  });
}

export async function adminCloseTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  return guard(async () => {
    await closeTicket(db, { ticketId: str(fd, "ticketId"), actorId: admin.id, asAdmin: true });
    return done("تیکت بسته شد.");
  });
}

export async function setKycAction(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  return guard(async () => {
    const status = str(fd, "status");
    if (!["none", "pending", "verified", "rejected"].includes(status)) throw new DomainError("وضعیت معتبر نیست.");
    await setKycStatus(db, str(fd, "userId"), status as "none" | "pending" | "verified" | "rejected");
    return done("وضعیت احراز هویت به‌روز شد.");
  });
}

export async function savePlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const result = await guard(async () => {
    const num = (k: string) => toAsciiDigits(str(fd, k)).replace(/[,٬\s]/g, "");
    await savePlan(db, str(fd, "id") || null, {
      name: str(fd, "name"),
      accountSize: num("accountSize"),
      price: num("price"),
      phase1Target: num("phase1Target"),
      phase2Target: num("phase2Target"),
      maxDailyLoss: num("maxDailyLoss"),
      maxTotalLoss: num("maxTotalLoss"),
      minTradingDays: num("minTradingDays"),
      leverage: str(fd, "leverage"),
      profitSplit: num("profitSplit"),
      platform: str(fd, "platform") || PLATFORM.name,
      sortOrder: num("sortOrder") || "0",
      isActive: fd.get("isActive") === "on",
      isPopular: fd.get("isPopular") === "on",
      profitCapEnabled: fd.get("profitCapEnabled") === "on",
      profitCapPct: num("profitCapPct").replace("٫", ".") || undefined,
      profitCapPhases: fd.getAll("profitCapPhases").map(String),
      floatingRiskEnabled: fd.get("floatingRiskEnabled") === "on",
      floatingRiskPct: num("floatingRiskPct").replace("٫", ".") || undefined,
      floatingRiskPhases: fd.getAll("floatingRiskPhases").map(String),
      floatingRiskAction: str(fd, "floatingRiskAction") || "close",
      newsPhases: fd.getAll("newsPhases").map(String),
    });
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect("/admin/plans?saved=1");
}

export async function saveTargetPlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const result = await guard(async () => {
    const num = (k: string) => toAsciiDigits(str(fd, k)).replace(/[,٬\s]/g, "").replace("٫", ".");
    await saveTargetPlan(db, str(fd, "id"), {
      name: str(fd, "name"),
      price: num("price"),
      perUserLimit: num("perUserLimit"),
      sortOrder: num("sortOrder") || "0",
      isActive: fd.get("isActive") === "on",
      isPopular: fd.get("isPopular") === "on",
      newsPhases: fd.getAll("newsPhases").map(String),
    });
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect("/admin/plans?saved=1#target");
}

export async function saveTradingSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(async () => {
    const num = (key: string, label: string): number | null => {
      const raw = toAsciiDigits(str(fd, key)).replace(/[,٬\s$]/g, "").replace("٫", ".").replace(/^[−–]/, "-");
      if (raw === "") return null;
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new DomainError(`${label} عدد معتبری نیست.`);
      return n;
    };
    const changes: SettingsChange[] = INSTRUMENTS.filter((i) => fd.has(`c:${i.id}`) || fd.has(`m:${i.id}`)).map((i) => ({
      symbol: i.id,
      commissionPerLot: num(`c:${i.id}`, `کمیسیون ${i.id}`),
      askMarkupPips: num(`m:${i.id}`, `تغییر Ask ${i.id}`) ?? 0,
    }));
    await leaderCall("saveTradingSettings", { adminId: admin.id, changes });
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect("/admin/trading?saved=1");
}

function discountFields(fd: FormData) {
  const num = (key: string): number | null => {
    const raw = toAsciiDigits(str(fd, key)).replace(/[,٬\s$٪%]/g, "").replace("٫", ".");
    if (raw === "") return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new DomainError("عدد معتبر وارد کنید.");
    return n;
  };
  const value = num("value");
  if (value === null) throw new DomainError("مقدار تخفیف را وارد کنید.");
  const planIds = str(fd, "scope") === "some" ? fd.getAll("planIds").map(String).filter(Boolean) : null;
  if (planIds && planIds.length === 0) throw new DomainError("حداقل یک چالش را برای این کد انتخاب کنید.");
  return {
    fields: {
      code: str(fd, "code"),
      kind: str(fd, "kind") === "fixed" ? ("fixed" as const) : ("percent" as const),
      value,
      maxUses: num("maxUses"),
      note: str(fd, "note") || null,
      planIds,
    },
    validDays: num("validDays"),
  };
}

export async function createDiscountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(async () => {
    const { fields, validDays } = discountFields(fd);
    await createDiscountCode(db, admin.id, { ...fields, validDays });
  });
  if (result.error) return result;
  revalidatePath("/admin/discounts");
  redirect("/admin/discounts?saved=1");
}

export async function updateDiscountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(async () => {
    const { fields, validDays } = discountFields(fd);
    const expiry = str(fd, "expiry");
    if (expiry === "days" && validDays === null) throw new DomainError("تعداد روزهای اعتبار را وارد کنید.");
    await updateDiscountCode(db, admin.id, str(fd, "id"), {
      ...fields,
      validDays: expiry === "days" ? validDays : expiry === "none" ? null : undefined,
      isActive: fd.has("isActive"),
    });
  });
  if (result.error) return result;
  revalidatePath("/admin/discounts");
  redirect("/admin/discounts?updated=1");
}

export async function toggleDiscountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(async () => {
    await setDiscountActive(db, admin.id, str(fd, "id"), str(fd, "active") === "1");
  });
  if (result.error) return result;
  revalidatePath("/admin/discounts");
  return { ok: true };
}

export async function deleteDiscountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(async () => {
    await deleteDiscountCode(db, admin.id, str(fd, "id"));
  });
  if (result.error) return result;
  revalidatePath("/admin/discounts");
  redirect("/admin/discounts?deleted=1");
}

export async function createResetLinkAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  return guard(async () => {
    const link = await adminResetLink(db, admin.id, str(fd, "userId"), await siteOrigin());
    return { ok: true, message: link };
  });
}

const typedNumber = (raw: string) => {
  const clean = toAsciiDigits(raw).replace(/[,٬\s]/g, "").replace("٫", ".");
  return clean === "" ? NaN : Number(clean);
};

function rateInput(fd: FormData): NonNullable<SettingsInput["rate"]> {
  const n = (k: string) => {
    const v = typedNumber(str(fd, k));
    return Number.isNaN(v) ? undefined : v;
  };
  return {
    mode: str(fd, "rateMode") === "auto" ? "auto" : "manual",
    source: (["nobitex", "wallex", "custom"] as const).find((s) => s === str(fd, "rateSource")) ?? "nobitex",
    customUrl: str(fd, "rateCustomUrl"),
    customPath: str(fd, "rateCustomPath"),
    customUnit: str(fd, "rateCustomUnit") === "rial" ? "rial" : "toman",
    markupPct: n("rateMarkupPct") ?? 0,
    everyMinutes: n("rateEveryMinutes"),
    maxJumpPct: n("rateMaxJumpPct"),
  };
}

const rateNote = (r: Awaited<ReturnType<typeof refreshDollarRate>>) =>
  r.ok ? `نرخ دلار به‌روز شد: ${r.rate.toLocaleString("fa-IR")} تومان (بازار ${Math.round(r.market).toLocaleString("fa-IR")} تومان).` : `نرخ دلار به‌روز نشد و نرخ قبلی (${r.rate.toLocaleString("fa-IR")} تومان) ماند: ${r.error}`;

export async function saveSiteSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  if (str(fd, "intent") === "rate-refresh") {
    return guard(async () => {
      const saved = (await getSiteSettings(db)).payments.rate;
      const config = rateFrom({ ...rateInput(fd), mode: "auto" }, saved);
      const r = await refreshDollarRate(db, { config: { ...config, mode: saved.mode }, force: true });
      revalidatePath("/admin/settings");
      return r.ok ? { ok: true, message: rateNote(r) } : { error: rateNote(r) };
    });
  }
  if (str(fd, "intent") === "tetra-test") {
    return guard(async () => {
      const saved = (await getSiteSettings(db)).payments.tetraminator;
      const typed = str(fd, "tetraApiKey").trim();
      const apiKey = typed || (saved.apiKeyEnc ? decryptSecret(saved.apiKeyEnc) : "");
      if (!apiKey) throw new DomainError("برای آزمایش اتصال، کلید API تترامیناتور را وارد کنید.");
      const test = await tetraminatorTest({ apiKey, baseUrl: str(fd, "tetraBaseUrl").trim() || saved.baseUrl });
      return test.ok ? { ok: true, message: `تترامیناتور: ${test.message}` } : { error: `تترامیناتور: ${test.message}` };
    });
  }
  if (str(fd, "intent") === "np-test") {
    return guard(async () => {
      const saved = (await getSiteSettings(db)).payments.nowpayments;
      const typed = str(fd, "nowApiKey").trim();
      const apiKey = typed || (saved.apiKeyEnc ? decryptSecret(saved.apiKeyEnc) : "");
      if (!apiKey) throw new DomainError("برای آزمایش اتصال، کلید API درگاه ارز دیجیتال را وارد کنید.");
      const test = await nowpaymentsTest({ apiKey, sandbox: fd.get("nowSandbox") === "on" });
      return test.ok ? { ok: true, message: `NOWPayments: ${test.message}` } : { error: `NOWPayments: ${test.message}` };
    });
  }
  const result = await guard(async () => {
    const rateSettings = rateInput(fd);
    const rate = typedNumber(str(fd, "tomanPerUsd"));
    const min = typedNumber(str(fd, "tetraMinToman"));
    const max = typedNumber(str(fd, "tetraMaxToman"));
    await saveSiteSettings(db, admin.id, {
      autoPhase1: fd.get("autoPhase1") === "on",
      demo: fd.get("demo") === "on",
      paystarEnabled: fd.get("paystarEnabled") === "on",
      gatewayId: str(fd, "gatewayId"),
      signKey: str(fd, "signKey"),
      tomanPerUsd: Number.isNaN(rate) ? 0 : rate,
      afterPayout: str(fd, "afterPayout") === "reset" ? "reset" : "new_account",
      tetraminatorEnabled: fd.get("tetraminatorEnabled") === "on",
      tetraShopId: str(fd, "tetraShopId"),
      tetraApiKey: str(fd, "tetraApiKey"),
      tetraBaseUrl: str(fd, "tetraBaseUrl"),
      tetraMinToman: Number.isNaN(min) ? undefined : min,
      tetraMaxToman: Number.isNaN(max) ? undefined : max,
      tetraLinkKind: str(fd, "tetraLinkKind") === "choice" ? "choice" : "gateway",
      tetraPayPage: fd.has("tetraPayPage") ? str(fd, "tetraPayPage") : undefined,
      tetraCallbackBase: str(fd, "tetraCallbackBase"),
      nowEnabled: fd.get("nowpaymentsEnabled") === "on",
      nowSandbox: fd.get("nowSandbox") === "on",
      nowApiKey: str(fd, "nowApiKey"),
      nowIpnSecret: str(fd, "nowIpnSecret"),
      nowPayCurrency: str(fd, "nowPayCurrency"),
      nowCallbackBase: str(fd, "nowCallbackBase"),
      rate: rateSettings,
    });
  });
  if (result.error) return result;
  if ((await getSiteSettings(db)).payments.rate.mode === "auto") return done(`تنظیمات ذخیره شد. ${rateNote(await refreshDollarRate(db))}`);
  return done("تنظیمات ذخیره شد.");
}

export async function banUserAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId");
  let stillOpen = 0;
  const result = await guard(async () => {
    const busy = await banUser(db, { adminId: admin.id, userId, reason: str(fd, "reason") });
    if (busy.length) {
      stillOpen = await leaderCall("closeAllAsAdmin", { accountIds: busy, note: "صاحب حساب مسدود شد" });
    }
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect(`/admin/users/${userId}?done=banned${stillOpen ? `&open=${stillOpen}` : ""}`);
}

export async function unbanUserAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId");
  return decideThenGo(`/admin/users/${userId}?done=unbanned`, async () => {
    await unbanUser(db, { adminId: admin.id, userId });
  });
}

export async function deleteAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const accountId = str(fd, "accountId");
  let userId = "";
  const result = await guard(async () => {
    const list = await accountsToDelete(db, accountId);
    if (!list.length) throw new DomainError("حساب معاملاتی پیدا نشد.");
    const expected = list[0].login ?? "حذف";
    if (toAsciiDigits(str(fd, "confirm")).trim() !== expected) {
      throw new DomainError(list[0].login ? "برای تأیید، شماره حساب را دقیق وارد کنید." : "برای تأیید، کلمه «حذف» را وارد کنید.");
    }
    userId = list[0].userId;
    await leaderCall("release", { accountIds: list.map((a) => a.id) });
    await deleteTradingAccounts(db, { adminId: admin.id, accountId });
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect(`/admin/users/${userId}?done=deleted`);
}

export async function runFraudScanAction(_: ActionState, _fd: FormData): Promise<ActionState> {
  await requireAdmin();
  return guard(async () => {
    const r = await runFraudScan(db);
    return done(
      r.added || r.reopened
        ? `بررسی انجام شد: ${r.added.toLocaleString("fa-IR")} هشدار تازه${r.reopened ? ` و ${r.reopened.toLocaleString("fa-IR")} هشدار که بدتر شده بود` : ""}.`
        : "بررسی انجام شد؛ مورد تازه‌ای پیدا نشد.",
    );
  });
}

export async function setFraudAlertStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  return guard(async () => {
    const status = str(fd, "status") as FraudStatus;
    if (!FRAUD_STATUSES.includes(status)) throw new DomainError("وضعیت درست نیست.");
    await setFraudAlertStatus(db, { alertId: str(fd, "alertId"), status, note: str(fd, "note"), adminId: admin.id });
    return done(status === "confirmed" ? "به‌عنوان تقلب ثبت شد." : status === "dismissed" ? "به‌عنوان هشدار اشتباه بسته شد." : "دوباره باز شد.");
  });
}
