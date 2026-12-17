import type { Instrument } from "@/lib/trading/instruments";

export const usd = (n: number | null | undefined, sign = false) => {
  if (n == null || !Number.isFinite(n)) return "—";
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? "−" : sign && n > 0 ? "+" : ""}$${s}`;
};
export const usdCents = (c: number | null | undefined, sign = false) => (c == null ? "—" : usd(c / 100, sign));
export const px = (inst: Instrument | undefined, p: number | null | undefined) => (p == null ? "—" : p.toFixed(inst?.digits ?? 2));
export const lots = (v: number) => v.toFixed(2);
export const pctText = (v: number, digits = 2) => `${v.toFixed(digits)}%`;

export const TEHRAN_SHIFT_SEC = 12_600;

export const timeText = (ms: number | Date | null | undefined) =>
  ms == null
    ? "—"
    : new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tehran", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(ms);
