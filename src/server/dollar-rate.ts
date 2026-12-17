import { DomainError } from "@/lib/errors";
import { connectProblem, paymentFetch } from "@/server/outbound";

export const RATE_SOURCES = ["nobitex", "wallex", "custom"] as const;
export type RateSource = (typeof RATE_SOURCES)[number];

export const RATE_SOURCE_LABEL: Record<RateSource, string> = {
  nobitex: "نوبیتکس (تتر به ریال)",
  wallex: "والکس (تتر به تومان)",
  custom: "آدرس دلخواه",
};

export const NOBITEX_STATS = "https://api.nobitex.ir/market/stats?srcCurrency=usdt&dstCurrency=rls";
export const WALLEX_MARKETS = "https://api.wallex.ir/v1/markets";

export const RATE_BOUNDS = { min: 10_000, max: 10_000_000 };

export type CustomSource = { url: string; path: string; unit: "toman" | "rial" };
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export function readPath(value: unknown, path: string): unknown {
  const parts = path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .map((p) => p.trim())
    .filter(Boolean);
  let cur: unknown = value;
  for (const p of parts) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

function pick(latest: unknown, bid: unknown, ask: unknown): number | null {
  const last = num(latest);
  if (last && last > 0) return last;
  const b = num(bid);
  const a = num(ask);
  return b && a && b > 0 && a > 0 ? (b + a) / 2 : null;
}

async function getJson(url: string, fetchImpl?: Fetch): Promise<unknown> {
  const doFetch = fetchImpl ?? (await paymentFetch());
  let res: Response;
  try {
    res = await doFetch(url, { method: "GET", headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; rate-updater)" }, signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    const problem = connectProblem(e);
    throw new DomainError(problem ? `اتصال به منبع قیمت برقرار نشد: ${problem}` : "اتصال به منبع قیمت برقرار نشد");
  }
  if (!res.ok) throw new DomainError(`منبع قیمت خطای HTTP ${res.status} داد`);
  try {
    return await res.json();
  } catch {
    throw new DomainError("پاسخ منبع قیمت JSON نبود");
  }
}

export async function fetchMarketToman(source: RateSource, opts: { custom?: CustomSource; fetchImpl?: Fetch } = {}): Promise<number> {
  let toman: number | null = null;
  if (source === "nobitex") {
    const json = await getJson(NOBITEX_STATS, opts.fetchImpl);
    const s = readPath(json, "stats.usdt-rls") as Record<string, unknown> | undefined;
    const rial = s ? pick(s.latest, s.bestBuy, s.bestSell) : null;
    toman = rial === null ? null : rial / 10;
  } else if (source === "wallex") {
    const json = await getJson(WALLEX_MARKETS, opts.fetchImpl);
    const s = readPath(json, "result.symbols.USDTTMN.stats") as Record<string, unknown> | undefined;
    toman = s ? pick(s.lastPrice, s.bidPrice, s.askPrice) : null;
  } else {
    const c = opts.custom;
    if (!c?.url || !c.path) throw new DomainError("آدرس و مسیر قیمت منبع دلخواه تعیین نشده است");
    const json = await getJson(c.url, opts.fetchImpl);
    const value = num(readPath(json, c.path));
    toman = value === null ? null : c.unit === "rial" ? value / 10 : value;
  }
  if (toman === null) throw new DomainError("قیمت در پاسخ منبع پیدا نشد");
  if (toman < RATE_BOUNDS.min || toman > RATE_BOUNDS.max) throw new DomainError(`قیمت دریافتی (${Math.round(toman)} تومان) باورپذیر نیست`);
  return toman;
}

export function applyMarkup(marketToman: number, markupPct: number): number {
  return Math.round((marketToman * (1 + markupPct / 100)) / 10) * 10;
}
