export const VARIZA_MIN_TOMAN = 1000;

export function varizaToman(amountCents: number, tomanPerUsd: number, markupPercent: number): number {
  if (!(amountCents > 0 && tomanPerUsd > 0 && markupPercent >= 0 && markupPercent <= 100)) throw new RangeError("invalid Variza price input");
  return Math.round((amountCents * tomanPerUsd * (10000 + Math.round(markupPercent * 100))) / 1_000_000);
}
