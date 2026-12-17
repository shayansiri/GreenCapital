import { inArray } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { siteSettings } from "@/server/db/schema";
import { decryptSecret, encryptSecret } from "@/server/crypto";
import { DomainError } from "@/lib/errors";
import { isLocalAddress, TETRAMINATOR_API, TETRAMINATOR_MAX_TOMAN, TETRAMINATOR_MIN_TOMAN, TETRAMINATOR_PAY_PAGE, validPayPageTemplate } from "@/server/tetraminator";
import { RATE_SOURCES, type RateSource } from "@/server/dollar-rate";

export type RateSettings = {
  mode: "manual" | "auto";
  source: RateSource;
  customUrl: string;
  customPath: string;
  customUnit: "toman" | "rial";
  markupPct: number;
  everyMinutes: number;
  maxJumpPct: number;
  lastAt: number | null;
  lastMarket: number | null;
  lastSource: RateSource | null;
  lastError: string | null;
  lastErrorAt: number | null;
};

export const DEFAULT_RATE: RateSettings = {
  mode: "manual",
  source: "nobitex",
  customUrl: "",
  customPath: "",
  customUnit: "toman",
  markupPct: 0,
  everyMinutes: 30,
  maxJumpPct: 20,
  lastAt: null,
  lastMarket: null,
  lastSource: null,
  lastError: null,
  lastErrorAt: null,
};
import { logActivity } from "./activity";

export type DeliverySettings = {
  autoPhase1: boolean;
  afterPayout: "new_account" | "reset";
};

export type PaymentSettings = {
  demo: boolean;
  tomanPerUsd: number;
  rate: RateSettings;
  paystar: {
    enabled: boolean;
    gatewayId: string;
    signKeyEnc: string | null;
    tomanPerUsd: number;
  };
  tetraminator: {
    enabled: boolean;
    shopId: string;
    apiKeyEnc: string | null;
    baseUrl: string;
    minToman: number;
    maxToman: number;
    linkKind: "gateway" | "choice";
    payPage: string;
    callbackBase: string;
  };
  nowpayments: {
    enabled: boolean;
    sandbox: boolean;
    apiKeyEnc: string | null;
    ipnSecretEnc: string | null;
    payCurrency: string;
    callbackBase: string;
  };
};

export type VarizaSettings = { enabled: boolean; apiKeyEnc: string | null; secretEnc: string | null; markupPct: number; expiresIn: "30m" | "1h" | "2h"; card: string };
export type SiteSettings = { delivery: DeliverySettings; payments: PaymentSettings; variza?: VarizaSettings };

export const DEFAULT_SETTINGS: SiteSettings = {
  delivery: { autoPhase1: true, afterPayout: "new_account" },
  payments: {
    demo: true,
    tomanPerUsd: 0,
    rate: DEFAULT_RATE,
    paystar: { enabled: false, gatewayId: "", signKeyEnc: null, tomanPerUsd: 0 },
    tetraminator: {
      enabled: false,
      shopId: "",
      apiKeyEnc: null,
      baseUrl: TETRAMINATOR_API,
      minToman: TETRAMINATOR_MIN_TOMAN,
      maxToman: TETRAMINATOR_MAX_TOMAN,
      linkKind: "gateway",
      payPage: TETRAMINATOR_PAY_PAGE,
      callbackBase: "",
    },
    nowpayments: { enabled: false, sandbox: false, apiKeyEnc: null, ipnSecretEnc: null, payCurrency: "", callbackBase: "" },
  },
};

const KEYS = ["delivery", "payments"] as const;

export async function getSiteSettings(ex: Executor): Promise<SiteSettings> {
  const rows = await ex.select().from(siteSettings).where(inArray(siteSettings.key, [...KEYS, "variza"]));
  const saved = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value) as unknown]));
  const delivery = { ...DEFAULT_SETTINGS.delivery, ...(saved.delivery as Partial<DeliverySettings> | undefined) };
  const p = saved.payments as Partial<PaymentSettings> | undefined;
  const tomanPerUsd = p?.tomanPerUsd ?? p?.paystar?.tomanPerUsd ?? 0;
  const payments: PaymentSettings = {
    ...DEFAULT_SETTINGS.payments,
    ...p,
    tomanPerUsd,
    rate: { ...DEFAULT_RATE, ...p?.rate },
    paystar: { ...DEFAULT_SETTINGS.payments.paystar, ...p?.paystar, tomanPerUsd },
    tetraminator: { ...DEFAULT_SETTINGS.payments.tetraminator, ...p?.tetraminator },
    nowpayments: { ...DEFAULT_SETTINGS.payments.nowpayments, ...p?.nowpayments },
  };
  return { delivery, payments, variza: saved.variza as VarizaSettings | undefined };
}

export function paystarCredentials(s: SiteSettings, opts: { evenIfOff?: boolean } = {}): { gatewayId: string; signKey: string; tomanPerUsd: number } | null {
  const p = s.payments.paystar;
  const rate = s.payments.tomanPerUsd;
  if ((!p.enabled && !opts.evenIfOff) || !p.gatewayId || !p.signKeyEnc || !(rate > 0)) return null;
  return { gatewayId: p.gatewayId, signKey: decryptSecret(p.signKeyEnc), tomanPerUsd: rate };
}

export type TetraminatorCredentials = {
  shopId: string;
  apiKey: string;
  baseUrl: string;
  tomanPerUsd: number;
  minToman: number;
  maxToman: number;
  linkKind: "gateway" | "choice";
  payPage: string;
  callbackBase: string;
};

export function tetraminatorCredentials(s: SiteSettings, opts: { evenIfOff?: boolean } = {}): TetraminatorCredentials | null {
  const t = s.payments.tetraminator;
  const rate = s.payments.tomanPerUsd;
  if ((!t.enabled && !opts.evenIfOff) || !t.apiKeyEnc || !(rate > 0)) return null;
  return {
    shopId: t.shopId,
    apiKey: decryptSecret(t.apiKeyEnc),
    baseUrl: t.baseUrl || TETRAMINATOR_API,
    tomanPerUsd: rate,
    minToman: t.minToman,
    maxToman: t.maxToman,
    linkKind: t.linkKind === "choice" ? "choice" : "gateway",
    payPage: t.payPage || TETRAMINATOR_PAY_PAGE,
    callbackBase: t.callbackBase ?? "",
  };
}

export type NowPaymentsCredentials = { apiKey: string; ipnSecret: string; sandbox: boolean; payCurrency: string; callbackBase: string };

export function nowpaymentsCredentials(s: SiteSettings, opts: { evenIfOff?: boolean } = {}): NowPaymentsCredentials | null {
  const n = s.payments.nowpayments;
  if ((!n.enabled && !opts.evenIfOff) || !n.apiKeyEnc || !n.ipnSecretEnc) return null;
  return { apiKey: decryptSecret(n.apiKeyEnc), ipnSecret: decryptSecret(n.ipnSecretEnc), sandbox: n.sandbox, payCurrency: n.payCurrency ?? "", callbackBase: n.callbackBase ?? "" };
}

export type SettingsInput = {
  autoPhase1: boolean;
  afterPayout?: DeliverySettings["afterPayout"];
  demo: boolean;
  paystarEnabled: boolean;
  gatewayId: string;
  signKey: string;
  tomanPerUsd: number;
  tetraminatorEnabled?: boolean;
  tetraShopId?: string;
  tetraApiKey?: string;
  tetraBaseUrl?: string;
  tetraMinToman?: number;
  tetraMaxToman?: number;
  tetraLinkKind?: "gateway" | "choice";
  tetraPayPage?: string;
  tetraCallbackBase?: string;
  nowEnabled?: boolean;
  nowSandbox?: boolean;
  nowApiKey?: string;
  nowIpnSecret?: string;
  nowPayCurrency?: string;
  nowCallbackBase?: string;
  rate?: Partial<Pick<RateSettings, "mode" | "source" | "customUrl" | "customPath" | "customUnit" | "markupPct" | "everyMinutes" | "maxJumpPct">>;
};

export async function saveSiteSettings(ex: Executor, adminId: string, input: SettingsInput) {
  const current = await getSiteSettings(ex);
  const gatewayId = input.gatewayId.trim();
  const signKey = input.signKey.trim();
  const rate = rateFrom(input.rate, current.payments.rate);
  const tomanPerUsd = rate.mode === "auto" ? current.payments.tomanPerUsd : input.tomanPerUsd;
  if (!Number.isFinite(tomanPerUsd) || tomanPerUsd < 0 || tomanPerUsd > 100_000_000) {
    throw new DomainError("نرخ دلار به تومان معتبر نیست.");
  }
  const noRate = rate.mode === "auto" ? "نرخ خودکار دلار هنوز دریافت نشده است؛ منبع را بررسی کنید یا نرخ را دستی وارد کنید." : null;
  if (gatewayId.length > 200 || signKey.length > 500) throw new DomainError("شناسه درگاه یا کلید امضا طولانی‌تر از حد مجاز است.");
  const signKeyEnc = signKey ? encryptSecret(signKey) : current.payments.paystar.signKeyEnc;
  if (input.paystarEnabled) {
    if (!gatewayId) throw new DomainError("برای فعال کردن پی‌استار، شناسه درگاه (gateway_id) را وارد کنید.");
    if (!signKeyEnc) throw new DomainError("برای فعال کردن پی‌استار، کلید امضا (sign key) را وارد کنید.");
    if (!(tomanPerUsd > 0)) throw new DomainError(noRate ?? "برای فعال کردن پی‌استار، نرخ دلار به تومان را وارد کنید.");
  }
  const tetraminator = tetraminatorFrom(input, current.payments.tetraminator);
  if (tetraminator.enabled) {
    if (!tetraminator.shopId) throw new DomainError("برای فعال کردن تترامیناتور، شناسه فروشگاه را وارد کنید.");
    if (!tetraminator.apiKeyEnc) throw new DomainError("برای فعال کردن تترامیناتور، کلید API را وارد کنید.");
    if (!(tomanPerUsd > 0)) throw new DomainError(noRate ?? "برای فعال کردن تترامیناتور، نرخ دلار به تومان را وارد کنید.");
  }
  const nowpayments = nowpaymentsFrom(input, current.payments.nowpayments);
  if (nowpayments.enabled) {
    if (!nowpayments.apiKeyEnc) throw new DomainError("برای فعال کردن درگاه ارز دیجیتال، کلید API را وارد کنید.");
    if (!nowpayments.ipnSecretEnc) throw new DomainError("برای فعال کردن درگاه ارز دیجیتال، کلید IPN را وارد کنید (بدون آن اعلان‌های پرداخت بررسی نمی‌شوند).");
  }
  if (!input.demo && !input.paystarEnabled && !tetraminator.enabled && !nowpayments.enabled && !current.variza?.enabled) {
    throw new DomainError("دست‌کم یک روش پرداخت باید فعال بماند؛ پرداخت آزمایشی، پی‌استار، تترامیناتور یا ارز دیجیتال.");
  }
  const next: SiteSettings = {
    delivery: { autoPhase1: input.autoPhase1, afterPayout: input.afterPayout === "reset" ? "reset" : input.afterPayout === "new_account" ? "new_account" : current.delivery.afterPayout },
    payments: {
      demo: input.demo,
      tomanPerUsd,
      rate,
      paystar: { enabled: input.paystarEnabled, gatewayId, signKeyEnc, tomanPerUsd },
      tetraminator,
      nowpayments,
    },
  };
  const now = new Date();
  await ex.transaction(async (tx) => {
    for (const key of KEYS) {
      const value = JSON.stringify(next[key]);
      await tx
        .insert(siteSettings)
        .values({ key, value, updatedBy: adminId, updatedAt: now })
        .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedBy: adminId, updatedAt: now } });
    }
    const parts = [
      `تحویل خودکار فاز ۱: ${next.delivery.autoPhase1 ? "روشن" : "خاموش"}`,
      `بعد از برداشت سود: ${next.delivery.afterPayout === "new_account" ? "حساب واقعی بعدی" : "ریست همان حساب"}`,
      `پی‌استار: ${input.paystarEnabled ? "فعال" : "غیرفعال"}`,
      `تترامیناتور: ${tetraminator.enabled ? "فعال" : "غیرفعال"}`,
      `نرخ دلار: ${rate.mode === "auto" ? `خودکار (${rate.source}${rate.markupPct ? `، ${rate.markupPct}٪` : ""})` : `دستی ${tomanPerUsd}`}`,
      input.tetraApiKey?.trim() ? "کلید API تازه تترامیناتور ذخیره شد" : null,
      `ارز دیجیتال (NOWPayments): ${nowpayments.enabled ? "فعال" : "غیرفعال"}${nowpayments.enabled && nowpayments.sandbox ? " (حالت سندباکس)" : ""}`,
      input.nowApiKey?.trim() ? "کلید API تازه NOWPayments ذخیره شد" : null,
      input.nowIpnSecret?.trim() ? "کلید IPN تازه NOWPayments ذخیره شد" : null,
      `پرداخت آزمایشی: ${input.demo ? "روشن" : "خاموش"}`,
      signKey ? "کلید امضای تازه ذخیره شد" : null,
    ].filter(Boolean);
    await logActivity(tx, { actorId: adminId, action: "settings.updated", entityType: "settings", entityId: "site", summary: parts.join("، ") });
  });
  return next;
}

function tetraminatorFrom(input: SettingsInput, saved: PaymentSettings["tetraminator"]): PaymentSettings["tetraminator"] {
  const shopId = (input.tetraShopId ?? saved.shopId).trim();
  const apiKey = (input.tetraApiKey ?? "").trim();
  const baseUrl = (input.tetraBaseUrl ?? saved.baseUrl).trim().replace(/\/+$/, "") || TETRAMINATOR_API;
  const minToman = input.tetraMinToman ?? saved.minToman;
  const maxToman = input.tetraMaxToman ?? saved.maxToman;
  if (shopId.length > 100 || apiKey.length > 500) throw new DomainError("شناسه فروشگاه یا کلید API تترامیناتور طولانی‌تر از حد مجاز است.");
  let url: URL | null = null;
  try {
    url = new URL(baseUrl);
  } catch {
    url = null;
  }
  if (!url || url.protocol !== "https:") throw new DomainError("آدرس پایه (Base URL) تترامیناتور باید یک آدرس https باشد.");
  const callbackBase = (input.tetraCallbackBase ?? saved.callbackBase ?? "").trim().replace(/\/+$/, "");
  if (callbackBase) {
    let ok = false;
    try {
      ok = new URL(callbackBase).protocol === "https:";
    } catch {
      ok = false;
    }
    if (!ok || isLocalAddress(callbackBase)) throw new DomainError("آدرس عمومی وب‌هوک تترامیناتور باید یک آدرس https عمومی باشد (نه localhost یا شبکه داخلی).");
  }
  const payPage = (input.tetraPayPage ?? saved.payPage ?? "").trim() || TETRAMINATOR_PAY_PAGE;
  if (!validPayPageTemplate(payPage)) {
    throw new DomainError("آدرس صفحه پرداخت تترامیناتور باید یک آدرس https با {pay_id} باشد، مثل https://pay.tetraminator.com/invoice/{pay_id}/bank");
  }
  if (!Number.isInteger(minToman) || !Number.isInteger(maxToman) || minToman < 1 || maxToman <= minToman) {
    throw new DomainError("حداقل و حداکثر مبلغ تترامیناتور باید عدد صحیح و حداقل کمتر از حداکثر باشد.");
  }
  return {
    enabled: input.tetraminatorEnabled ?? saved.enabled,
    shopId,
    apiKeyEnc: apiKey ? encryptSecret(apiKey) : saved.apiKeyEnc,
    baseUrl,
    minToman,
    maxToman,
    linkKind: (input.tetraLinkKind ?? saved.linkKind) === "choice" ? "choice" : "gateway",
    payPage,
    callbackBase,
  };
}

function nowpaymentsFrom(input: SettingsInput, saved: PaymentSettings["nowpayments"]): PaymentSettings["nowpayments"] {
  const apiKey = (input.nowApiKey ?? "").trim();
  const ipnSecret = (input.nowIpnSecret ?? "").trim();
  if (apiKey.length > 500 || ipnSecret.length > 500) throw new DomainError("کلید API یا کلید IPN درگاه ارز دیجیتال طولانی‌تر از حد مجاز است.");
  const payCurrency = (input.nowPayCurrency ?? saved.payCurrency ?? "").trim().toLowerCase();
  if (payCurrency && !/^[a-z0-9]{2,30}$/.test(payCurrency)) throw new DomainError("ارز پرداخت باید کد NOWPayments یک ارز باشد، مثل usdttrc20 یا btc (خالی بماند، خریدار انتخاب می‌کند).");
  const callbackBase = (input.nowCallbackBase ?? saved.callbackBase ?? "").trim().replace(/\/+$/, "");
  if (callbackBase) {
    let ok = false;
    try {
      ok = new URL(callbackBase).protocol === "https:";
    } catch {
      ok = false;
    }
    if (!ok || isLocalAddress(callbackBase)) throw new DomainError("آدرس عمومی وب‌هوک درگاه ارز دیجیتال باید یک آدرس https عمومی باشد (نه localhost یا شبکه داخلی).");
  }
  return {
    enabled: input.nowEnabled ?? saved.enabled,
    sandbox: input.nowSandbox ?? saved.sandbox,
    apiKeyEnc: apiKey ? encryptSecret(apiKey) : saved.apiKeyEnc,
    ipnSecretEnc: ipnSecret ? encryptSecret(ipnSecret) : saved.ipnSecretEnc,
    payCurrency,
    callbackBase,
  };
}

export function rateFrom(input: SettingsInput["rate"], saved: RateSettings): RateSettings {
  const next: RateSettings = { ...saved, ...Object.fromEntries(Object.entries(input ?? {}).filter(([, v]) => v !== undefined)) };
  next.mode = next.mode === "auto" ? "auto" : "manual";
  if (!(RATE_SOURCES as readonly string[]).includes(next.source)) next.source = "nobitex";
  next.customUnit = next.customUnit === "rial" ? "rial" : "toman";
  next.customUrl = next.customUrl.trim();
  next.customPath = next.customPath.trim();
  if (!Number.isFinite(next.markupPct) || next.markupPct < -20 || next.markupPct > 50) throw new DomainError("درصد افزوده نرخ دلار باید بین ۲۰- و ۵۰ باشد.");
  if (!Number.isInteger(next.everyMinutes) || next.everyMinutes < 5 || next.everyMinutes > 1440) throw new DomainError("فاصله به‌روزرسانی نرخ دلار باید بین ۵ و ۱۴۴۰ دقیقه باشد.");
  if (!Number.isFinite(next.maxJumpPct) || next.maxJumpPct < 1 || next.maxJumpPct > 100) throw new DomainError("حداکثر تغییر پذیرفتنی نرخ دلار باید بین ۱ و ۱۰۰ درصد باشد.");
  if (next.mode === "auto" && next.source === "custom") {
    let ok = false;
    try {
      ok = new URL(next.customUrl).protocol === "https:";
    } catch {
      ok = false;
    }
    if (!ok) throw new DomainError("آدرس منبع دلخواه نرخ دلار باید یک آدرس https باشد.");
    if (!next.customPath) throw new DomainError("مسیر قیمت در پاسخ منبع دلخواه را وارد کنید (مثلاً data.price).");
  }
  return next;
}

export async function savePaymentSettings(ex: Executor, payments: PaymentSettings, updatedBy: string | null = null) {
  const value = JSON.stringify(payments);
  const now = new Date();
  await ex
    .insert(siteSettings)
    .values({ key: "payments", value, updatedBy, updatedAt: now })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt: now } });
}
