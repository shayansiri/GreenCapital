import type { Executor } from "@/server/db";
import { applyMarkup, fetchMarketToman, RATE_SOURCE_LABEL, type RateSource } from "@/server/dollar-rate";
import { isDomainError } from "@/lib/errors";
import { getSiteSettings, savePaymentSettings, type RateSettings } from "./site-settings";

export type RateRefresh =
  | { ok: true; rate: number; market: number; source: RateSource }
  | { ok: false; skipped?: boolean; error: string; rate: number };

export async function refreshDollarRate(
  ex: Executor,
  opts: { config?: Partial<RateSettings>; force?: boolean; now?: Date; fetchImpl?: (url: string, init: RequestInit) => Promise<Response> } = {},
): Promise<RateRefresh> {
  const settings = await getSiteSettings(ex);
  const cfg: RateSettings = { ...settings.payments.rate, ...opts.config };
  const current = settings.payments.tomanPerUsd;
  if (cfg.mode !== "auto" && !opts.force) return { ok: false, skipped: true, error: "نرخ دلار دستی است.", rate: current };

  const now = +(opts.now ?? new Date());
  const order: RateSource[] = cfg.source === "custom" ? ["custom"] : [cfg.source, ...(["nobitex", "wallex"] as const).filter((s) => s !== cfg.source)];
  const errors: string[] = [];
  for (const source of order) {
    let market: number;
    try {
      market = await fetchMarketToman(source, { custom: { url: cfg.customUrl, path: cfg.customPath, unit: cfg.customUnit }, fetchImpl: opts.fetchImpl });
    } catch (e) {
      if (!isDomainError(e)) console.error(`[rate] ${source}`, e);
      errors.push(`${RATE_SOURCE_LABEL[source]}: ${isDomainError(e) ? e.message : "خطای ناشناخته"}`);
      continue;
    }
    const last = cfg.lastMarket;
    if (last && !opts.force && (Math.abs(market - last) / last) * 100 > cfg.maxJumpPct) {
      errors.push(
        `${RATE_SOURCE_LABEL[source]}: قیمت ${Math.round(market)} تومان بیش از ${cfg.maxJumpPct}٪ با قیمت قبلی (${Math.round(last)} تومان) فرق دارد؛ اگر درست است «به‌روزرسانی همین حالا» را بزنید`,
      );
      break;
    }
    const rate = applyMarkup(market, cfg.markupPct);
    const payments = settings.payments;
    await savePaymentSettings(ex, {
      ...payments,
      tomanPerUsd: rate,
      paystar: { ...payments.paystar, tomanPerUsd: rate },
      rate: { ...cfg, lastAt: now, lastMarket: market, lastSource: source, lastError: null, lastErrorAt: null },
    });
    return { ok: true, rate, market, source };
  }
  const error = errors.join(" · ") || "هیچ منبعی پاسخ نداد";
  await savePaymentSettings(ex, { ...settings.payments, rate: { ...cfg, lastError: error, lastErrorAt: now } });
  return { ok: false, error, rate: current };
}

export function rateDue(r: RateSettings, now = Date.now()): boolean {
  if (r.mode !== "auto") return false;
  const lastTry = Math.max(r.lastAt ?? 0, r.lastErrorAt ?? 0);
  return now - lastTry >= r.everyMinutes * 60_000;
}

export function rateStale(r: RateSettings, now = Date.now()): boolean {
  return r.mode === "auto" && (!r.lastAt || now - r.lastAt > 3 * r.everyMinutes * 60_000);
}
