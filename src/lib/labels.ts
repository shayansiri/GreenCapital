import type { AccountStatus, KycStatus, OrderStatus, Phase, TicketStatus, TicketType } from "@/server/db/schema";

export const PHASE_LABEL: Record<Phase, string> = {
  phase1: "فاز ۱",
  phase2: "فاز ۲",
  funded: "حساب واقعی",
  demo: "حساب دمو",
  tournament: "حساب تورنومنت",
  target1: "مرحله چالش",
  target2: "مرحله پرداخت",
};

export const PHASE_CAPTION: Record<Phase, string> = {
  phase1: "مرحله ارزیابی",
  phase2: "مرحله تأیید",
  funded: "معامله با سرمایه شرکت",
  demo: "تمرین با موجودی آزمایشی",
  tournament: "رقابت در Trade Jackpot",
  target1: "چالش هدف: رسیدن به هدف",
  target2: "چالش هدف: دوباره به هدف، جایزه",
};

export const ACCOUNT_STATUS_LABEL: Record<AccountStatus, string> = {
  awaiting_credentials: "در انتظار تخصیص حساب",
  active: "فعال",
  passed: "پاس شده",
  failed: "ناموفق",
  closed: "تسویه‌شده",
};

export const TICKET_TYPE_LABEL: Record<TicketType, string> = {
  phase1_passed: "اعلام پاس شدن فاز ۱",
  phase2_passed: "اعلام پاس شدن فاز ۲ و دریافت حساب واقعی",
  withdrawal: "درخواست برداشت سود",
  kyc: "احراز هویت",
  general: "پشتیبانی عمومی",
  target_prize: "دریافت جایزه چالش هدف",
};

export const TICKET_TYPE_SHORT: Record<TicketType, string> = {
  phase1_passed: "پاس فاز ۱",
  phase2_passed: "پاس فاز ۲",
  withdrawal: "برداشت سود",
  kyc: "احراز هویت",
  general: "عمومی",
  target_prize: "جایزه چالش هدف",
};

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: "باز",
  in_review: "در حال بررسی",
  approved: "تأیید شده",
  rejected: "رد شده",
  closed: "بسته شده",
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "در انتظار پرداخت",
  paid: "پرداخت شده",
  failed: "ناموفق",
  refunded: "مسترد شده",
  demo: "دمو",
};

export const KYC_STATUS_LABEL: Record<KycStatus, string> = {
  none: "انجام نشده",
  pending: "در حال بررسی",
  verified: "تأیید شده",
  rejected: "رد شده",
};

export type Tone = "neutral" | "info" | "good" | "warn" | "bad" | "gold";

export const ACCOUNT_STATUS_TONE: Record<AccountStatus, Tone> = {
  awaiting_credentials: "warn",
  active: "info",
  passed: "good",
  failed: "bad",
  closed: "neutral",
};

export const TICKET_STATUS_TONE: Record<TicketStatus, Tone> = {
  open: "warn",
  in_review: "info",
  approved: "good",
  rejected: "bad",
  closed: "neutral",
};

export const ORDER_STATUS_TONE: Record<OrderStatus, Tone> = {
  pending: "warn",
  paid: "good",
  failed: "bad",
  refunded: "neutral",
  demo: "neutral",
};

export const KYC_STATUS_TONE: Record<KycStatus, Tone> = {
  none: "neutral",
  pending: "warn",
  verified: "good",
  rejected: "bad",
};
