import { describe, expect, it } from "vitest";
import { addDays, dayKeyFa, dayKeyToJalali, jalaliMonthLength, jalaliToDayKey } from "@/lib/jalali";

const icu = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", { timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric" });
function icuParts(key: string): [number, number, number] {
  const parts = Object.fromEntries(icu.formatToParts(new Date(`${key}T12:00:00Z`)).map((p) => [p.type, p.value]));
  return [Number(parts.year), Number(parts.month), Number(parts.day)];
}

describe("jalali dates", () => {
  it("match the browser's Persian calendar every day from 2015 to 2045, both ways", () => {
    for (let key = "2015-01-01"; key <= "2045-12-31"; key = addDays(key, 1)) {
      const j = dayKeyToJalali(key);
      expect(j, key).toEqual(icuParts(key));
      expect(jalaliToDayKey(...j)).toBe(key);
    }
  });

  it("know the length of Esfand and write dates in Persian", () => {
    expect(jalaliMonthLength(1403, 12)).toBe(30);
    expect(jalaliMonthLength(1404, 12)).toBe(29);
    expect(jalaliMonthLength(1405, 1)).toBe(31);
    expect(jalaliMonthLength(1405, 7)).toBe(30);
    expect(dayKeyFa("2026-11-12")).toBe("۲۱ آبان ۱۴۰۵");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
