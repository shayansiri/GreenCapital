import type { Instrument } from "./instruments";
import { nyOffset } from "./candles";

export function marketOpen(inst: Instrument, t: number): boolean {
  if (inst.weekends) return true;
  const ny = new Date(t + nyOffset(t));
  const day = ny.getUTCDay();
  const minutes = ny.getUTCHours() * 60 + ny.getUTCMinutes();
  if (day === 6) return false;
  if (day === 5 && minutes >= 17 * 60) return false;
  if (day === 0 && minutes < 17 * 60) return false;
  return true;
}
