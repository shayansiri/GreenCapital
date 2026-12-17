
export type Group = "forex" | "metal" | "energy" | "index" | "crypto";

export interface Instrument {
  id: string;
  name: string;
  group: Group;
  digits: number;
  pip: number;
  contractSize: number;
  quote: string;
  lotStep: number;
  minLot: number;
  maxLot: number;
  commissionPerLot: number;
  weekends: boolean;
  dukascopy?: { name: string; factor: number };
  binance?: string;
  sim: { price: number; vol: number; spread: number };
  retired?: boolean;
}

export const GROUP_MAX_LEVERAGE: Record<Group, number> = {
  forex: 100,
  metal: 30,
  energy: 20,
  index: 20,
  crypto: 3,
};

export const GROUP_LABEL: Record<Group, string> = {
  forex: "فارکس",
  metal: "فلزات",
  energy: "کالاها",
  index: "شاخص‌ها",
  crypto: "ارز دیجیتال",
};

const FX_FA: Record<string, string> = {
  EUR: "یورو",
  USD: "دلار",
  GBP: "پوند",
  JPY: "ین",
  CHF: "فرانک",
  CAD: "دلار کانادا",
  AUD: "دلار استرالیا",
  NZD: "دلار نیوزیلند",
  ZAR: "راند",
  CNH: "یوان",
  SGD: "دلار سنگاپور",
  TRY: "لیر",
};

function fx(pair: string, price: number, spreadPips: number, vol = 0.006): Instrument {
  const base = pair.slice(0, 3);
  const quote = pair.slice(3);
  const jpy = quote === "JPY";
  const pip = jpy ? 0.01 : 0.0001;
  return {
    id: pair,
    name: `${FX_FA[base]} / ${FX_FA[quote]}`,
    group: "forex",
    digits: jpy ? 3 : 5,
    pip,
    contractSize: 100_000,
    quote,
    lotStep: 0.01,
    minLot: 0.01,
    maxLot: 50,
    commissionPerLot: 5,
    weekends: false,
    dukascopy: { name: pair, factor: jpy ? 1e3 : 1e5 },
    sim: { price, vol, spread: spreadPips * pip },
  };
}

type CfdSpec = Omit<Instrument, "lotStep" | "minLot" | "weekends"> & Partial<Pick<Instrument, "lotStep" | "minLot">>;
const cfd = (s: CfdSpec): Instrument => ({ lotStep: 0.01, minLot: 0.01, weekends: false, ...s });

function coin(id: string, name: string, binance: string, digits: number, price: number, dukascopy?: Instrument["dukascopy"]): Instrument {
  return {
    id,
    name,
    group: "crypto",
    digits,
    pip: 10 ** -digits,
    contractSize: 1,
    quote: "USD",
    lotStep: 0.01,
    minLot: 0.01,
    maxLot: 100,
    commissionPerLot: 0,
    weekends: true,
    binance,
    dukascopy,
    sim: { price, vol: 0.03, spread: price * 0.0003 },
  };
}

export const INSTRUMENTS: Instrument[] = [
  fx("EURUSD", 1.085, 0.8),
  fx("GBPUSD", 1.27, 1),
  fx("USDJPY", 150, 1),
  fx("USDCHF", 0.88, 1.2),
  fx("USDCAD", 1.36, 1.2),
  fx("AUDUSD", 0.66, 1),
  fx("NZDUSD", 0.6, 1.4),
  fx("EURGBP", 0.85, 1.2),
  fx("EURJPY", 162, 1.6),
  fx("GBPJPY", 190, 2.2),
  fx("AUDJPY", 99, 1.8),
  fx("EURAUD", 1.64, 2),
  fx("EURCHF", 0.95, 1.6),
  fx("GBPCHF", 1.12, 2.2),
  fx("EURCAD", 1.48, 2.2),
  fx("EURNZD", 1.8, 3),
  fx("GBPAUD", 1.93, 2.8),
  fx("GBPCAD", 1.74, 3),
  fx("GBPNZD", 2.12, 4),
  fx("AUDCAD", 0.9, 2),
  fx("AUDCHF", 0.58, 2),
  fx("AUDNZD", 1.1, 2.5),
  fx("NZDCAD", 0.81, 2.5),
  fx("NZDCHF", 0.53, 2.5),
  fx("NZDJPY", 88, 2),
  fx("CADCHF", 0.64, 2.2),
  fx("CADJPY", 108, 2),
  fx("CHFJPY", 170, 2.5),
  fx("EURZAR", 20.5, 120, 0.01),
  fx("USDCNH", 7.2, 15, 0.004),
  fx("USDSGD", 1.34, 3, 0.004),
  fx("USDTRY", 34, 300, 0.008),
  cfd({ id: "XAUUSD", name: "طلا", group: "metal", digits: 2, pip: 0.1, contractSize: 100, quote: "USD", maxLot: 20, commissionPerLot: 5, dukascopy: { name: "XAUUSD", factor: 1e3 }, sim: { price: 2650, vol: 0.01, spread: 0.25 } }),
  cfd({ id: "XAGUSD", name: "نقره", group: "metal", digits: 3, pip: 0.01, contractSize: 5000, quote: "USD", maxLot: 20, commissionPerLot: 5, dukascopy: { name: "XAGUSD", factor: 1e3 }, sim: { price: 31, vol: 0.015, spread: 0.025 } }),
  cfd({ id: "XAUEUR", name: "طلا / یورو", group: "metal", digits: 2, pip: 0.1, contractSize: 100, quote: "EUR", maxLot: 20, commissionPerLot: 5, sim: { price: 2450, vol: 0.01, spread: 0.5 } }),
  cfd({ id: "XAUXAG", name: "طلا / نقره", group: "metal", digits: 3, pip: 0.01, contractSize: 100, quote: "XAG", maxLot: 20, commissionPerLot: 5, sim: { price: 85, vol: 0.012, spread: 0.08 } }),
  cfd({ id: "XPTUSD", name: "پلاتین", group: "metal", digits: 2, pip: 0.1, contractSize: 100, quote: "USD", maxLot: 20, commissionPerLot: 5, sim: { price: 960, vol: 0.015, spread: 2 } }),
  cfd({ id: "XCUUSD", name: "مس", group: "metal", digits: 5, pip: 0.0001, contractSize: 10_000, quote: "USD", maxLot: 50, commissionPerLot: 5, sim: { price: 4.5, vol: 0.015, spread: 0.002 } }),
  cfd({ id: "USOIL", name: "نفت آمریکا (WTI)", group: "energy", digits: 2, pip: 0.01, contractSize: 100, quote: "USD", maxLot: 50, commissionPerLot: 0, dukascopy: { name: "LIGHTCMDUSD", factor: 1e3 }, sim: { price: 72, vol: 0.02, spread: 0.03 } }),
  cfd({ id: "UKOIL", name: "نفت برنت", group: "energy", digits: 2, pip: 0.01, contractSize: 100, quote: "USD", maxLot: 50, commissionPerLot: 0, dukascopy: { name: "BRENTCMDUSD", factor: 1e3 }, sim: { price: 76, vol: 0.02, spread: 0.03 } }),
  cfd({ id: "SUGARUSD", name: "شکر", group: "energy", digits: 5, pip: 0.0001, contractSize: 100_000, quote: "USD", maxLot: 50, commissionPerLot: 0, sim: { price: 0.21, vol: 0.02, spread: 0.0004 } }),
  cfd({ id: "WHEATUSD", name: "گندم", group: "energy", digits: 3, pip: 0.01, contractSize: 1_000, quote: "USD", maxLot: 50, commissionPerLot: 0, sim: { price: 5.5, vol: 0.02, spread: 0.03 } }),
  cfd({ id: "US30", name: "داوجونز", group: "index", digits: 1, pip: 1, contractSize: 1, quote: "USD", maxLot: 100, commissionPerLot: 0, dukascopy: { name: "USA30IDXUSD", factor: 1e3 }, sim: { price: 42000, vol: 0.01, spread: 2 } }),
  cfd({ id: "NAS100", name: "نزدک", group: "index", digits: 1, pip: 1, contractSize: 1, quote: "USD", maxLot: 100, commissionPerLot: 0, dukascopy: { name: "USATECHIDXUSD", factor: 1e3 }, sim: { price: 20000, vol: 0.013, spread: 1.5 } }),
  cfd({ id: "SPX500", name: "اس‌اندپی ۵۰۰", group: "index", digits: 2, pip: 0.1, contractSize: 1, quote: "USD", maxLot: 100, commissionPerLot: 0, dukascopy: { name: "USA500IDXUSD", factor: 1e3 }, sim: { price: 5800, vol: 0.01, spread: 0.5 } }),
];

export const RETIRED_INSTRUMENTS: Instrument[] = [
  cfd({ id: "GER40", name: "داکس آلمان", group: "index", digits: 1, pip: 1, contractSize: 1, quote: "EUR", maxLot: 100, commissionPerLot: 0, dukascopy: { name: "DEUIDXEUR", factor: 1e3 }, sim: { price: 19500, vol: 0.011, spread: 1.5 } }),
  cfd({ id: "UK100", name: "فوتسی ۱۰۰", group: "index", digits: 1, pip: 1, contractSize: 1, quote: "GBP", maxLot: 100, commissionPerLot: 0, dukascopy: { name: "GBRIDXGBP", factor: 1e3 }, sim: { price: 8300, vol: 0.009, spread: 1 } }),
  cfd({ id: "JPN225", name: "نیکی ۲۲۵", group: "index", digits: 0, pip: 1, contractSize: 10, quote: "JPY", maxLot: 100, commissionPerLot: 0, dukascopy: { name: "JPNIDXJPY", factor: 1e3 }, sim: { price: 39000, vol: 0.012, spread: 10 } }),
  coin("BTCUSD", "بیت‌کوین", "BTCUSDT", 2, 65000, { name: "BTCUSD", factor: 10 }),
  coin("ETHUSD", "اتریوم", "ETHUSDT", 2, 3000, { name: "ETHUSD", factor: 10 }),
  coin("SOLUSD", "سولانا", "SOLUSDT", 3, 150),
  coin("BNBUSD", "بایننس‌کوین", "BNBUSDT", 2, 580),
  coin("XRPUSD", "ریپل", "XRPUSDT", 5, 0.6),
  coin("DOGEUSD", "دوج‌کوین", "DOGEUSDT", 6, 0.12),
  coin("LTCUSD", "لایت‌کوین", "LTCUSDT", 2, 70),
  coin("ADAUSD", "کاردانو", "ADAUSDT", 5, 0.4),
].map((i) => ({ ...i, retired: true }));

export const ALL_INSTRUMENTS: Instrument[] = [...INSTRUMENTS, ...RETIRED_INSTRUMENTS];

export const TRADED_GROUPS: Group[] = (["forex", "metal", "energy", "index", "crypto"] as Group[]).filter((g) => INSTRUMENTS.some((i) => i.group === g));

export const INSTRUMENT_MAP: Record<string, Instrument> = Object.fromEntries(ALL_INSTRUMENTS.map((i) => [i.id, i]));

export const unitOf = (inst: Instrument): "pip" | "point" => (inst.group === "index" || inst.group === "crypto" ? "point" : "pip");
export const unitFa = (inst: Instrument) => (unitOf(inst) === "pip" ? "پیپ" : "پوینت");

export function instrument(id: string): Instrument | undefined {
  return INSTRUMENT_MAP[id];
}

export const CROSS_RATES: Record<string, { pair: string; via: string }> = { ZAR: { pair: "EURZAR", via: "EUR" } };

export function currencyPairs(currency: string): string[] {
  if (currency === "USD") return [];
  const direct = ALL_INSTRUMENTS.find((i) => i.id === `${currency}USD` || i.id === `USD${currency}`);
  if (direct) return [direct.id];
  const cross = CROSS_RATES[currency];
  return cross ? [cross.pair, ...currencyPairs(cross.via)] : [];
}

export function conversionPairs(inst: Instrument): string[] {
  return currencyPairs(inst.quote);
}

export const CONVERSION_SYMBOLS = [...new Set(ALL_INSTRUMENTS.flatMap(conversionPairs))];

export const DEFAULT_WATCHLIST = ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "XAGUSD", "US30", "NAS100", "SPX500", "USOIL"];
