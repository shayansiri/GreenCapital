const TZ = "Asia/Tehran";

const intFmt = new Intl.NumberFormat("fa-IR");
const dateFmt = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeZone: TZ });
const dateTimeFmt = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short", timeZone: TZ });
const shortDayFmt = new Intl.DateTimeFormat("fa-IR", { month: "short", day: "numeric", timeZone: TZ });

const fractionFmts = new Map<number, Intl.NumberFormat>();

export function faNum(n: number, maximumFractionDigits = 0): string {
  if (maximumFractionDigits === 0) return intFmt.format(n);
  let f = fractionFmts.get(maximumFractionDigits);
  if (!f) fractionFmts.set(maximumFractionDigits, (f = new Intl.NumberFormat("fa-IR", { maximumFractionDigits })));
  return f.format(n);
}

const idFmt = new Intl.NumberFormat("fa-IR", { useGrouping: false });

export function faId(n: number): string {
  return idFmt.format(n);
}

export function usd(dollars: number): string {
  return `${faNum(dollars)} دلار`;
}

export function money(cents: number): string {
  return `${faNum(cents / 100, 2)} دلار`;
}

export function sizeLabel(dollars: number): string {
  if (dollars >= 1_000_000) return `${faNum(dollars / 1_000_000, 1)} میلیون دلار`;
  if (dollars >= 1000) return `${faNum(dollars / 1000)} هزار دلار`;
  return usd(dollars);
}

export function pct(value: number, digits = 1): string {
  return `${faNum(value, digits)}٪`;
}

export function faDate(d: Date | number | null | undefined): string {
  if (d == null) return "—";
  return dateFmt.format(d);
}

export function faDateTime(d: Date | number | null | undefined): string {
  if (d == null) return "—";
  return dateTimeFmt.format(d);
}

export function faShortDay(d: Date | number): string {
  return shortDayFmt.format(d);
}

export function toAsciiDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}
