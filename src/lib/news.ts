import { NEWS_WINDOW_MINUTES } from "@/config/business";
import { INSTRUMENTS, INSTRUMENT_MAP, type Instrument } from "@/lib/trading/instruments";
import { faNum } from "@/lib/format";
import { phasesText, type RiskPhase } from "@/lib/risk-rules";


export const NEWS_CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "CNH", "ZAR", "SGD", "TRY"] as const;
export type NewsCurrency = (typeof NEWS_CURRENCIES)[number];
export const NEWS_CURRENCY_LABEL: Record<NewsCurrency, string> = {
  USD: "دلار آمریکا",
  EUR: "یورو",
  GBP: "پوند انگلیس",
  JPY: "ین ژاپن",
  CHF: "فرانک سوئیس",
  CAD: "دلار کانادا",
  AUD: "دلار استرالیا",
  NZD: "دلار نیوزیلند",
  CNH: "یوان چین",
  ZAR: "راند آفریقای جنوبی",
  SGD: "دلار سنگاپور",
  TRY: "لیر ترکیه",
};
export const isNewsCurrency = (c: string): c is NewsCurrency => (NEWS_CURRENCIES as readonly string[]).includes(c);

export const NEWS_WINDOW_MS = NEWS_WINDOW_MINUTES * 60_000;

export type NewsItem = { id: string; at: number; currency: string; title: string };

export function newsCurrenciesOf(inst: Instrument): NewsCurrency[] {
  const codes = inst.group === "forex" ? [inst.id.slice(0, 3), inst.id.slice(3, 6)] : [inst.quote, ...(inst.group === "metal" ? ["USD"] : [])];
  return NEWS_CURRENCIES.filter((c) => codes.includes(c));
}

const bySymbol = new Map<string, NewsCurrency[]>();
export function symbolNewsCurrencies(symbol: string): NewsCurrency[] {
  let hit = bySymbol.get(symbol);
  if (!hit) {
    const inst = INSTRUMENT_MAP[symbol];
    hit = inst ? newsCurrenciesOf(inst) : [];
    bySymbol.set(symbol, hit);
  }
  return hit;
}

export function newsSymbols(currency: string): string[] {
  return INSTRUMENTS.filter((i) => !i.retired && symbolNewsCurrencies(i.id).includes(currency as NewsCurrency)).map((i) => i.id);
}

export const newsWindow = (at: number) => ({ from: at - NEWS_WINDOW_MS, to: at + NEWS_WINDOW_MS });

export function activeNewsFor(events: readonly NewsItem[], symbol: string, now: number): NewsItem | null {
  const currencies = symbolNewsCurrencies(symbol);
  if (!currencies.length) return null;
  let found: NewsItem | null = null;
  for (const e of events) {
    if (now < e.at - NEWS_WINDOW_MS || now >= e.at + NEWS_WINDOW_MS || !currencies.includes(e.currency as NewsCurrency)) continue;
    if (!found || e.at > found.at) found = e;
  }
  return found;
}

const clockFmt = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" });
export const newsClock = (t: number) => clockFmt.format(t);

export function newsName(e: NewsItem): string {
  const label = isNewsCurrency(e.currency) ? `${NEWS_CURRENCY_LABEL[e.currency]} (${e.currency})` : e.currency;
  return `خبر مهم ${label} «${e.title}» ساعت ${newsClock(e.at)}`;
}

export function newsBlockText(e: NewsItem, symbol: string): string {
  return `به‌خاطر ${newsName(e)}، معامله روی ${symbol} از ${newsClock(newsWindow(e.at).from)} تا ${newsClock(newsWindow(e.at).to)} ممکن نیست.`;
}

export const NEWS_WINDOW_TEXT = `${faNum(NEWS_WINDOW_MINUTES)} دقیقه قبل تا ${faNum(NEWS_WINDOW_MINUTES)} دقیقه بعد از خبر`;


export const WEEKDAY_FA = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"] as const;

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" });
export const tehranDay = (t: number) => dayFmt.format(t);

const weekdayOf = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
export const weekdayFa = (day: string) => WEEKDAY_FA[weekdayOf(day)];

export function weekStartOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - ((weekdayOf(day) + 1) % 7)));
  return t.toISOString().slice(0, 10);
}

export function weekDays(start: string): string[] {
  const [y, m, d] = start.split("-").map(Number);
  return Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
}

export const isNewsEntryDay = (t: number) => [6, 0].includes(weekdayOf(tehranDay(t)));

export function parseNewsTime(input: string): string | null {
  const ascii = input.trim().replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
  const m = /^(\d{1,2})\s*[:.٫]\s*(\d{2})$/.exec(ascii);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

export function tehranMoment(day: string, time: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return Date.UTC(y, m - 1, d, h, min) - 3.5 * 3_600_000;
}

export function tehranTimeInput(t: number): string {
  const d = new Date(t + 3.5 * 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}


export function newsRuleRow(banned: readonly RiskPhase[]): { label: string; value: string; detail: string } {
  if (!banned.length) return { label: "معامله روی اخبار", value: "آزاد", detail: "در همه مراحل؛ پوزیشن‌ها هنگام اخبار مهم باز می‌مانند" };
  return {
    label: "معامله روی اخبار",
    value: `±${faNum(NEWS_WINDOW_MINUTES)} دقیقه`,
    detail: `${phasesText([...banned])}: معاملات باز نمادهای ارز خبر ${faNum(NEWS_WINDOW_MINUTES)} دقیقه قبل از آن خودکار بسته می‌شوند و تا ${faNum(NEWS_WINDOW_MINUTES)} دقیقه بعد معامله‌ای باز نمی‌شود`,
  };
}
