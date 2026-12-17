import { faNum, money } from "./format";

type Discount = { kind: "percent" | "fixed"; value: number };

export function discountFor(code: Discount, priceCents: number): number {
  const off = code.kind === "percent" ? Math.round((priceCents * code.value) / 100) : code.value;
  return Math.max(0, Math.min(priceCents, off));
}

export function discountLabel(code: Discount): string {
  return code.kind === "percent" ? `${faNum(code.value)}٪` : money(code.value);
}
