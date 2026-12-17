import { SHORT_TRADE_SECONDS } from "@/config/business";
import { CROSS_RATES, GROUP_MAX_LEVERAGE, unitFa, type Instrument } from "./instruments";


export type Side = "buy" | "sell";
export type PendingType = "buy_limit" | "sell_limit" | "buy_stop" | "sell_stop";
export type Quote = { symbol: string; bid: number; ask: number; time: number };
export type QuoteLookup = (symbol: string) => Quote | undefined;

export const dirOf = (side: Side) => (side === "buy" ? 1 : -1);
export const mid = (q: Quote) => (q.bid + q.ask) / 2;
export const openPriceOf = (side: Side, q: Quote) => (side === "buy" ? q.ask : q.bid);
export const closePriceOf = (side: Side, q: Quote) => (side === "buy" ? q.bid : q.ask);

export const draggedOutField = (side: Side, price: number, q: Quote): "sl" | "tp" =>
  (side === "buy" ? 1 : -1) * (price - closePriceOf(side, q)) > 0 ? "tp" : "sl";
export const pendingSide = (t: PendingType): Side => (t.startsWith("buy") ? "buy" : "sell");
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const toCents = (usd: number) => Math.round(usd * 100);

export function usdPerUnit(currency: string, quote: QuoteLookup): number | null {
  if (currency === "USD") return 1;
  const direct = quote(`${currency}USD`);
  if (direct) return mid(direct);
  const inverse = quote(`USD${currency}`);
  if (inverse) return 1 / mid(inverse);
  const cross = CROSS_RATES[currency];
  if (cross) {
    const q = quote(cross.pair);
    const via = usdPerUnit(cross.via, quote);
    if (q && via !== null) return via / mid(q);
  }
  return null;
}

export function profitUsd(inst: Instrument, side: Side, volume: number, open: number, close: number, quote: QuoteLookup): number | null {
  const rate = usdPerUnit(inst.quote, quote);
  if (rate === null) return null;
  return (close - open) * dirOf(side) * volume * inst.contractSize * rate;
}

export function valuePerPriceUnit(inst: Instrument, volume: number, quote: QuoteLookup): number | null {
  const rate = usdPerUnit(inst.quote, quote);
  return rate === null ? null : volume * inst.contractSize * rate;
}

export function parseLeverage(text: string): number {
  const m = /^1:(\d+)$/.exec(text.trim());
  return m ? Math.max(1, Number(m[1])) : 100;
}

export function leverageFor(inst: Instrument, accountLeverage: number): number {
  return Math.min(accountLeverage, GROUP_MAX_LEVERAGE[inst.group]);
}

export function marginUsd(inst: Instrument, volume: number, price: number, accountLeverage: number, quote: QuoteLookup): number | null {
  const rate = usdPerUnit(inst.quote, quote);
  if (rate === null) return null;
  return (volume * inst.contractSize * price * rate) / leverageFor(inst, accountLeverage);
}

export function commissionUsd(perLot: number, volume: number): number {
  return round2(perLot * volume);
}

export function roundLots(lots: number, step: number): number {
  const decimals = Math.max(0, Math.round(-Math.log10(step)));
  return Number((Math.round(lots / step) * step).toFixed(decimals));
}

export function roundToTick(inst: Instrument, price: number): number {
  return Number(price.toFixed(inst.digits));
}

export function fmtPrice(inst: Instrument, price: number): string {
  return price.toFixed(inst.digits);
}

export function shareOfLots(inst: Instrument, volume: number, share: number): number | null {
  if (share >= 1) return volume;
  const lots = roundLots(Math.floor((volume * share) / inst.lotStep + 1e-9) * inst.lotStep, inst.lotStep);
  return lots >= inst.minLot ? lots : null;
}

export function checkVolume(inst: Instrument, volume: number): { volume: number } | { error: string } {
  if (!Number.isFinite(volume) || volume <= 0) return { error: "حجم معامله را وارد کنید." };
  const rounded = roundLots(volume, inst.lotStep);
  if (Math.abs(rounded - volume) > inst.lotStep / 1000) return { error: `حجم باید مضربی از ${inst.lotStep} لات باشد.` };
  if (rounded < inst.minLot) return { error: `حداقل حجم ${inst.minLot} لات است.` };
  if (rounded > inst.maxLot) return { error: `حداکثر حجم هر معامله ${inst.maxLot} لات است.` };
  return { volume: rounded };
}

export const maxTrailPips = (inst: Instrument) => Math.round((inst.sim.price * 0.1) / inst.pip);

export function checkTrail(inst: Instrument, pips: number): { pips: number } | { error: string } {
  const unit = unitFa(inst);
  if (!Number.isFinite(pips) || pips < 1) return { error: `فاصله حد ضرر متحرک باید حداقل ۱ ${unit} باشد.` };
  if (pips > maxTrailPips(inst)) return { error: `فاصله حد ضرر متحرک حداکثر ${maxTrailPips(inst)} ${unit} است.` };
  const ticks = Math.round((pips * inst.pip) / 10 ** -inst.digits);
  return { pips: Number(((ticks * 10 ** -inst.digits) / inst.pip).toFixed(6)) };
}

export function trailedStop(inst: Instrument, side: Side, sl: number | null, pips: number, q: Quote): number | null {
  const d = pips * inst.pip;
  const level = roundToTick(inst, side === "buy" ? q.bid - d : q.ask + d);
  if (sl === null) return level;
  return side === "buy" ? (level > sl ? level : null) : level < sl ? level : null;
}

export function checkStops(side: Side, ref: number, sl: number | null, tp: number | null): string | null {
  const d = dirOf(side);
  if (sl !== null && !(Number.isFinite(sl) && sl > 0 && d * (ref - sl) > 0)) {
    return side === "buy" ? "حد ضرر خرید باید پایین‌تر از قیمت باشد." : "حد ضرر فروش باید بالاتر از قیمت باشد.";
  }
  if (tp !== null && !(Number.isFinite(tp) && tp > 0 && d * (tp - ref) > 0)) {
    return side === "buy" ? "حد سود خرید باید بالاتر از قیمت باشد." : "حد سود فروش باید پایین‌تر از قیمت باشد.";
  }
  return null;
}

export type TpLevel = { price: number; volume: number };

export const MAX_TP_LEVELS = 4;

const faNum = (n: number) => n.toLocaleString("fa-IR");

export function checkTpLevels(
  inst: Instrument,
  side: Side,
  ref: number,
  volume: number,
  levels: TpLevel[],
  tp: number | null,
): { levels: TpLevel[] } | { error: string } {
  if (levels.length > MAX_TP_LEVELS) return { error: `حداکثر ${faNum(MAX_TP_LEVELS)} مرحله پیش از حد سود نهایی می‌توانید داشته باشید.` };
  const d = dirOf(side);
  const out: TpLevel[] = [];
  let prev = ref;
  let sum = 0;
  for (const [i, level] of levels.entries()) {
    const n = faNum(i + 1);
    const price = Number.isFinite(level.price) ? roundToTick(inst, level.price) : NaN;
    if (!(price > 0 && d * (price - ref) > 0)) {
      return { error: `حد سود مرحله ${n} باید ${side === "buy" ? "بالاتر" : "پایین‌تر"} از قیمت فعلی باشد.` };
    }
    if (d * (price - prev) <= 0) return { error: `حد سود مرحله ${n} باید از مرحله قبل دورتر باشد.` };
    if (tp !== null && d * (tp - price) <= 0) return { error: "حد سود نهایی باید از همه مراحل حد سود دورتر باشد." };
    const v = checkVolume(inst, level.volume);
    if ("error" in v) return { error: `حجم مرحله ${n}: ${v.error}` };
    sum += v.volume;
    prev = price;
    out.push({ price, volume: v.volume });
  }
  if (out.length && roundLots(volume - sum, inst.lotStep) < inst.minLot) {
    return { error: `مجموع حجم مراحل باید کمتر از حجم پوزیشن باشد تا دست‌کم ${inst.minLot} لات برای مرحله آخر بماند.` };
  }
  return { levels: out };
}

export function tpReached(side: Side, price: number, q: Quote): boolean {
  const px = closePriceOf(side, q);
  return side === "buy" ? px >= price : px <= price;
}

export function checkPendingPrice(type: PendingType, price: number, q: Quote): string | null {
  if (!(Number.isFinite(price) && price > 0)) return "قیمت سفارش را وارد کنید.";
  switch (type) {
    case "buy_limit":
      return price < q.ask ? null : "قیمت خرید لیمیت باید پایین‌تر از قیمت فعلی باشد.";
    case "buy_stop":
      return price > q.ask ? null : "قیمت خرید استاپ باید بالاتر از قیمت فعلی باشد.";
    case "sell_limit":
      return price > q.bid ? null : "قیمت فروش لیمیت باید بالاتر از قیمت فعلی باشد.";
    case "sell_stop":
      return price < q.bid ? null : "قیمت فروش استاپ باید پایین‌تر از قیمت فعلی باشد.";
  }
}

export function pendingTriggered(type: PendingType, price: number, q: Quote): boolean {
  switch (type) {
    case "buy_limit":
      return q.ask <= price;
    case "buy_stop":
      return q.ask >= price;
    case "sell_limit":
      return q.bid >= price;
    case "sell_stop":
      return q.bid <= price;
  }
}

export function stopHit(side: Side, sl: number | null, tp: number | null, q: Quote): "sl" | "tp" | null {
  const px = closePriceOf(side, q);
  if (side === "buy") {
    if (sl !== null && px <= sl) return "sl";
    if (tp !== null && px >= tp) return "tp";
  } else {
    if (sl !== null && px >= sl) return "sl";
    if (tp !== null && px <= tp) return "tp";
  }
  return null;
}

export type LossRules = { maxDailyLoss: number; maxTotalLoss: number };

export function lossFloors(startCents: number, dayStartCents: number, rules: LossRules) {
  return {
    daily: Math.round((dayStartCents * (100 - rules.maxDailyLoss)) / 100),
    total: Math.round((startCents * (100 - rules.maxTotalLoss)) / 100),
  };
}

export const DAILY_PROFIT_CAP = 2;

export function profitCapCents(dayStartCents: number, pct = DAILY_PROFIT_CAP): number {
  return Math.round((dayStartCents * (100 + pct)) / 100);
}

export const SHORT_TRADE_PHASES: readonly string[] = ["phase1", "phase2", "funded", "target1", "target2"];

export const isShortTrade = (phase: string, openTime: number, closeTime: number) =>
  SHORT_TRADE_PHASES.includes(phase) && closeTime - openTime < SHORT_TRADE_SECONDS * 1000;

export function breachOf(equityCents: number, floors: { daily: number; total: number }): "daily" | "total" | null {
  if (equityCents <= floors.total) return "total";
  if (equityCents <= floors.daily) return "daily";
  return null;
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();

export function dayKeyOf(time: number, timeZone: string): string {
  let f = dayFormats.get(timeZone);
  if (!f) dayFormats.set(timeZone, (f = new Intl.DateTimeFormat("en-CA", { timeZone })));
  return f.format(time);
}
