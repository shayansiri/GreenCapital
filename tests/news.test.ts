import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { newsEvents, plans, users } from "@/server/db/schema";
import { deleteNews, newsBetween, saveNews } from "@/server/services/news";
import { getPlan, savePlan, saveTargetPlan } from "@/server/services/plans";
import {
  activeNewsFor,
  isNewsEntryDay,
  newsBlockText,
  newsCurrenciesOf,
  newsRuleRow,
  newsSymbols,
  parseNewsTime,
  tehranDay,
  tehranMoment,
  tehranTimeInput,
  weekDays,
  weekStartOf,
  weekdayFa,
} from "@/lib/news";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import { planRiskLimits } from "@/lib/risk-rules";
import { targetSizeOf } from "@/lib/target";

const at = Date.UTC(2026, 11, 4, 13, 30);

describe("high-impact news", () => {
  it("moves the symbols of its currency: both of a pair's, the dollar for metals, the quote currency for the rest", () => {
    expect(newsCurrenciesOf(INSTRUMENT_MAP.EURUSD)).toEqual(["USD", "EUR"]);
    expect(newsCurrenciesOf(INSTRUMENT_MAP.GBPJPY)).toEqual(["GBP", "JPY"]);
    expect(newsCurrenciesOf(INSTRUMENT_MAP.XAUUSD)).toEqual(["USD"]);
    expect(newsCurrenciesOf(INSTRUMENT_MAP.XAUEUR)).toEqual(["USD", "EUR"]);
    expect(newsCurrenciesOf(INSTRUMENT_MAP.US30)).toEqual(["USD"]);
    expect(newsCurrenciesOf(INSTRUMENT_MAP.GER40)).toEqual(["EUR"]);
    expect(newsCurrenciesOf(INSTRUMENT_MAP.USOIL)).toEqual(["USD"]);
    expect(newsSymbols("JPY")).toEqual(["USDJPY", "EURJPY", "GBPJPY", "AUDJPY", "NZDJPY", "CADJPY", "CHFJPY"]);
    expect(newsSymbols("JPY")).not.toContain("JPN225");
    expect(newsSymbols("USD")).toEqual(expect.arrayContaining(["EURUSD", "XAUUSD", "XAUEUR", "US30", "USOIL"]));
    expect(newsSymbols("USD").every((s) => !INSTRUMENT_MAP[s].retired)).toBe(true);
  });

  it("runs from 2 minutes before to 2 minutes after, on its currency's symbols only", () => {
    const news = [{ id: "n1", at, currency: "USD", title: "NFP" }];
    expect(activeNewsFor(news, "EURUSD", at - 120_001)).toBeNull();
    expect(activeNewsFor(news, "EURUSD", at - 120_000)?.id).toBe("n1");
    expect(activeNewsFor(news, "XAUUSD", at + 119_999)?.id).toBe("n1");
    expect(activeNewsFor(news, "EURUSD", at + 120_000)).toBeNull();
    expect(activeNewsFor(news, "EURGBP", at)).toBeNull();
    expect(newsBlockText(news[0], "EURUSD")).toBe("به‌خاطر خبر مهم دلار آمریکا (USD) «NFP» ساعت ۱۷:۰۰، معامله روی EURUSD از ۱۶:۵۸ تا ۱۷:۰۲ ممکن نیست.");
  });

  it("works in Tehran time and Iran's Saturday-to-Friday weeks", () => {
    expect(tehranDay(at)).toBe("2026-12-04");
    expect(weekdayFa("2026-12-04")).toBe("جمعه");
    expect(weekStartOf("2026-12-04")).toBe("2026-11-28");
    expect(weekStartOf("2026-11-28")).toBe("2026-11-28");
    expect(weekStartOf("2026-11-29")).toBe("2026-11-28");
    expect(weekDays("2026-11-28")).toEqual(["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(tehranMoment("2026-12-04", "17:00")).toBe(at);
    expect(tehranTimeInput(at)).toBe("17:00");
    expect(tehranDay(tehranMoment("2026-12-05", "00:30"))).toBe("2026-12-05");
    expect(isNewsEntryDay(tehranMoment("2026-12-05", "09:00"))).toBe(true);
    expect(isNewsEntryDay(tehranMoment("2026-12-06", "23:59"))).toBe(true);
    expect(isNewsEntryDay(tehranMoment("2026-12-07", "00:00"))).toBe(false);
  });

  it("reads the clock time the admin types", () => {
    expect(parseNewsTime("16:30")).toBe("16:30");
    expect(parseNewsTime("۹:۰۵")).toBe("09:05");
    expect(parseNewsTime(" 8.30 ")).toBe("08:30");
    expect(parseNewsTime("24:00")).toBeNull();
    expect(parseNewsTime("16:3")).toBeNull();
    expect(parseNewsTime("")).toBeNull();
  });

  it("is entered, changed and deleted by the admin, without duplicates", async () => {
    const [admin] = await db.insert(users).values({ name: "ادمین", email: "news-admin@test", passwordHash: "x", role: "admin" }).returning();
    const saved = await saveNews(db, admin.id, { day: "2026-12-04", time: "۱۷:۰۰", currency: "USD", title: " Non-Farm Payrolls " });
    expect(saved).toMatchObject({ at, currency: "USD", title: "Non-Farm Payrolls" });
    await expect(saveNews(db, admin.id, { day: "2026-12-04", time: "17:00", currency: "USD", title: "Non-Farm Payrolls" })).rejects.toThrow("قبلاً ثبت شده");
    await expect(saveNews(db, admin.id, { day: "2026-12-04", time: "25:00", currency: "USD", title: "x y" })).rejects.toThrow("ساعت خبر");
    await expect(saveNews(db, admin.id, { day: "2026-12-04", time: "17:00", currency: "BTC", title: "x y" })).rejects.toThrow("ارز خبر");
    await expect(saveNews(db, admin.id, { day: "2026-12-04", time: "17:00", currency: "EUR", title: "" })).rejects.toThrow("عنوان خبر");

    const moved = await saveNews(db, admin.id, { day: "2026-12-04", time: "17:30", currency: "USD", title: "Non-Farm Payrolls" }, saved.id);
    expect(moved).toMatchObject({ id: saved.id, at: at + 30 * 60_000 });
    expect(await newsBetween(db, at, at + 86_400_000)).toEqual([moved]);
    await deleteNews(db, admin.id, saved.id);
    expect(await db.select().from(newsEvents).where(eq(newsEvents.id, saved.id))).toEqual([]);
    await expect(deleteNews(db, admin.id, saved.id)).rejects.toThrow("پیدا نشد");
  });
});

describe("news trading in each challenge's settings", () => {
  const planInput = {
    name: "چالش ۱۰ هزار",
    accountSize: "10000",
    price: "89",
    phase1Target: "8",
    phase2Target: "5",
    maxDailyLoss: "5",
    maxTotalLoss: "10",
    minTradingDays: "4",
    leverage: "1:100",
    profitSplit: "80",
    platform: "Green Trader",
    sortOrder: "0",
    isActive: true,
    isPopular: false,
  };

  it("is saved per stage for a two-phase challenge, and shown in its rules", async () => {
    const id = await savePlan(db, null, { ...planInput, newsPhases: ["phase2", "funded"] });
    const plan = (await getPlan(db, id))!;
    expect(plan.newsPhases).toBe("phase2,funded");
    expect(planRiskLimits(plan).news).toEqual(["phase2", "funded"]);
    expect(newsRuleRow(planRiskLimits(plan).news)).toMatchObject({ value: "±۲ دقیقه" });
    await savePlan(db, id, { ...planInput, newsPhases: [] });
    expect((await getPlan(db, id))!.newsPhases).toBe("");
    expect(newsRuleRow([])).toMatchObject({ value: "آزاد" });
    await expect(savePlan(db, id, { ...planInput, newsPhases: ["target1"] })).rejects.toThrow();
  });

  it("is saved per round for a target challenge", async () => {
    const [p] = await db
      .insert(plans)
      .values({ id: "target-news", kind: "target", name: "چالش هدف ۱۰۰", accountSize: 1000, priceCents: 1000, phase1Target: 10, phase2Target: 10, maxDailyLoss: 100, maxTotalLoss: 4, minTradingDays: 0, leverage: "1:100", profitSplit: 100, newsPhases: "target1,target2" })
      .returning();
    expect(targetSizeOf(p).news).toEqual(["target1", "target2"]);
    await saveTargetPlan(db, p.id, { name: p.name, price: "10", perUserLimit: "", sortOrder: "0", isActive: true, isPopular: false, newsPhases: ["target2"] });
    expect(targetSizeOf((await getPlan(db, p.id))!).news).toEqual(["target2"]);
    await expect(saveTargetPlan(db, p.id, { name: p.name, price: "10", perUserLimit: "", sortOrder: "0", isActive: true, isPopular: false, newsPhases: ["funded"] })).rejects.toThrow();
  });
});
