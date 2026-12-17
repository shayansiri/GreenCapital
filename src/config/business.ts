
export const BRAND = {
  name: "گرین کپیتال",
  latinName: "Green Capital",
  tagline: "پراپ فرم گرین کپیتال",
  supportEmail: "support@example.test",
};

export const TERMS_VERSION = "1405-09-12";

export const FIRST_PAYOUT_DAYS = 21;

export const PAYOUT_CYCLE_DAYS = 14;

export const SHORT_TRADE_SECONDS = 30;
export const NEWS_WINDOW_MINUTES = 2;

export const MAX_REAL_ACCOUNTS = 2;
export const MAX_CHALLENGE_ACCOUNTS = 4;

export const REQUIRE_KYC_FOR_FUNDED = true;

export const PAYMENT_METHODS = [
  { id: "usdt_trc20", label: "تتر (USDT) – شبکه TRC20" },
  { id: "rial_gateway", label: "درگاه پرداخت ریالی" },
] as const;
export type PaymentMethodId = (typeof PAYMENT_METHODS)[number]["id"];

export const RIAL_GATEWAY_LABEL = "درگاه پرداخت ریالی";

export const CRYPTO_GATEWAY_LABEL = "پرداخت با ارز دیجیتال";

export const traderPaymentMethodLabel = (id: string) =>
  id === "paystar" || id === "tetraminator" ? RIAL_GATEWAY_LABEL : id === "nowpayments" ? CRYPTO_GATEWAY_LABEL : paymentMethodLabel(id);

export const paymentMethodLabel = (id: string) =>
  id === "variza" ? "کارت به کارت (تأیید خودکار)" :
  id === "paystar"
    ? "درگاه پی‌استار"
    : id === "tetraminator"
      ? "درگاه تترامیناتور"
      : id === "nowpayments"
        ? "درگاه ارز دیجیتال (NOWPayments)"
      : id === "free"
        ? "رایگان"
        : id === "tournament_bonus"
          ? "جایزه ثبت‌نام تورنومنت"
          : id === "referral_bonus"
            ? "جایزه دعوت دوستان"
          : (PAYMENT_METHODS.find((m) => m.id === id)?.label ?? id);

export const PAYOUT_METHODS = [
  { id: "usdt_trc20", label: "تتر (USDT) – شبکه TRC20", addressLabel: "آدرس کیف پول TRC20", placeholder: "T…", pattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
  { id: "usdt_bep20", label: "تتر (USDT) – شبکه BEP20", addressLabel: "آدرس کیف پول BEP20", placeholder: "0x…", pattern: /^0x[0-9a-fA-F]{40}$/ },
] as const;
export type PayoutMethodId = (typeof PAYOUT_METHODS)[number]["id"];

export function payoutMethodInfo(id: string | null | undefined): { label: string; addressLabel: string } | null {
  const m = PAYOUT_METHODS.find((x) => x.id === id);
  if (m) return { label: m.label, addressLabel: m.addressLabel };
  return id === "bank_iban" ? { label: "واریز بانکی (روش قدیمی)", addressLabel: "شماره حساب" } : null;
}

export const UPLOAD_LIMITS = {
  maxFiles: 4,
  maxBytes: 5 * 1024 * 1024,
  mimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
};

export const SESSION_DAYS = 30;

export const PLATFORM = { name: "گرین تریدر", server: "GreenCapital-Live" };
