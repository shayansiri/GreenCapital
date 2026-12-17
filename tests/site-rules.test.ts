import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/server/db";
import { plans, ruleSets, users } from "@/server/db/schema";
import { TERMS_VERSION } from "@/config/business";
import { getRuleSet, listRuleVersions, saveRuleSet } from "@/server/services/site-rules";
import { purchaseChallenge } from "@/server/services/orders";
import { DEFAULT_RULE_ITEMS, checkRuleItems, parseRuleText, plainRuleText, rulesFor, rulesOfScope, type RuleItem } from "@/lib/site-rules";
import { dayKeyToJalali } from "@/lib/jalali";
import { tehranDayKey } from "@/lib/announcements";

const rule = (id: string, text: string, extra: Record<string, unknown> = {}) => ({ kind: "rule", id, text, bold: false, color: "default", important: false, place: "both", ...extra });
const heading = (id: string, text: string) => ({ kind: "heading", id, text });

const LEGACY = DEFAULT_RULE_ITEMS.filter((i) => !i.id.startsWith("r-t-") && !i.id.startsWith("h-target")).map((i) => {
  if (i.kind === "heading") return i;
  const { scope: _scope, ...r } = i;
  return r;
});
const forEveryKind = (items: typeof LEGACY) => items.map((i) => (i.kind === "rule" ? { ...i, scope: "all" } : i));

describe("rule text marks", () => {
  it("make parts bold, red or highlighted, nested or not, and leave an unclosed mark as typed", () => {
    expect(parseRuleText("حد ضرر **۵٪** است")).toEqual([{ text: "حد ضرر " }, { text: "۵٪", bold: true }, { text: " است" }]);
    expect(parseRuleText("!!ممنوع!! و ==توجه==")).toEqual([{ text: "ممنوع", red: true }, { text: " و " }, { text: "توجه", mark: true }]);
    expect(parseRuleText("**الف !!ب!!**")).toEqual([{ text: "الف ", bold: true }, { text: "ب", bold: true, red: true }]);
    expect(parseRuleText("۲ ** ۳ و !!")).toEqual([{ text: "۲ ** ۳ و !!" }]);
    expect(parseRuleText("****")).toEqual([{ text: "****" }]);
    expect(plainRuleText("**<b>x</b>** !!y!!")).toBe("<b>x</b> y");
  });

  it("show each rule where the admin chose, with the headings that still have rules", () => {
    const items = [heading("h1", "الف"), rule("a", "قانون صفحه خرید", { place: "purchase" }), heading("h2", "ب"), rule("b", "قانون همه جا"), rule("c", "فقط صفحه قوانین", { place: "rules" })] as RuleItem[];
    expect(rulesFor(items, "rules").map((i) => i.id)).toEqual(["h2", "b", "c"]);
    expect(rulesFor(items, "purchase").map((i) => i.id)).toEqual(["h1", "a", "h2", "b"]);
    expect(rulesFor(items, "all")).toHaveLength(5);
  });

  it("show each kind of challenge its own rules and those for every kind, and read a rule saved without a kind as for every kind", () => {
    const items = [
      heading("h1", "الف"),
      rule("a", "برای همه"),
      rule("b", "دو فازی", { scope: "challenge" }),
      heading("h2", "ب"),
      rule("c", "چالش هدف", { scope: "target" }),
      rule("d", "هدف، فقط صفحه خرید", { scope: "target", place: "purchase" }),
    ] as RuleItem[];
    expect(rulesFor(items, "purchase", "challenge").map((i) => i.id)).toEqual(["h1", "a", "b"]);
    expect(rulesFor(items, "purchase", "target").map((i) => i.id)).toEqual(["h1", "a", "h2", "c", "d"]);
    expect(rulesFor(items, "rules", "target").map((i) => i.id)).toEqual(["h1", "a", "h2", "c"]);
    expect(rulesOfScope(items, "all").map((i) => i.id)).toEqual(["h1", "a"]);
    expect(rulesOfScope(items, "target").map((i) => i.id)).toEqual(["h2", "c", "d"]);
    const parsed = checkRuleItems([rule("x", "قانون قدیمی")]);
    expect(parsed.ok && parsed.items[0]).toMatchObject({ scope: "all" });
    expect(checkRuleItems([rule("x", "قانون", { scope: "funded" })])).toMatchObject({ ok: false, index: 0 });
  });

  it("have the target challenge's own rules, and keep the two-phase ones from it", () => {
    const target = rulesFor(DEFAULT_RULE_ITEMS, "purchase", "target").map((i) => i.id);
    const twoPhase = rulesFor(DEFAULT_RULE_ITEMS, "purchase", "challenge").map((i) => i.id);
    expect(target).toEqual(expect.arrayContaining(["r-t-goal", "r-t-loss", "r-t-prize", "r-t-short", "r-abuse", "r-penalty"]));
    expect(target).not.toEqual(expect.arrayContaining(["r-daily"]));
    expect(target.some((id) => ["r-equity", "r-daily", "r-cap", "r-pass", "r-accounts", "r-short", "r-payout", "r-refund", "h-limits", "h-payouts"].includes(id))).toBe(false);
    expect(twoPhase.some((id) => id.startsWith("r-t-") || id.startsWith("h-target"))).toBe(false);
    expect(twoPhase).toEqual(expect.arrayContaining(["r-daily", "r-short", "r-abuse"]));
  });

  it("refuse an empty rule, a bad option and a list without rules, saying which item", () => {
    expect(checkRuleItems([rule("a", "قانون درست"), rule("b", "**  **")])).toMatchObject({ ok: false, index: 1, error: "متن قانون را بنویسید (دست‌کم ۳ حرف)." });
    expect(checkRuleItems([rule("a", "قانون درست", { color: "purple" })])).toMatchObject({ ok: false, index: 0 });
    expect(checkRuleItems([heading("h", "فقط تیتر")])).toMatchObject({ ok: false, index: null, error: "دست‌کم یک قانون بنویسید." });
    expect(checkRuleItems([rule("a", "قانون اول"), rule("a", "قانون دوم")])).toMatchObject({ ok: false, index: 1, error: "شناسه تکراری در فهرست." });
    expect(checkRuleItems("<script>")).toMatchObject({ ok: false });
    expect(checkRuleItems(DEFAULT_RULE_ITEMS)).toMatchObject({ ok: true });
  });
});

describe("site rules", () => {
  it("start as the built-in rules, save as new dated versions, and are recorded with each purchase", async () => {
    const [admin] = await db.insert(users).values({ name: "مدیر", email: "rules-admin@test", passwordHash: "x", role: "admin" }).returning();
    const [trader] = await db.insert(users).values({ name: "سارا", email: "rules-trader@test", passwordHash: "x" }).returning();
    const [plan] = await db
      .insert(plans)
      .values({ name: "چالش", accountSize: 5_000, priceCents: 4_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
      .returning();

    const builtIn = await getRuleSet(db);
    expect(builtIn).toMatchObject({ version: TERMS_VERSION, savedAt: null });
    expect(builtIn.items).toEqual(DEFAULT_RULE_ITEMS);

    await expect(saveRuleSet(db, admin.id, DEFAULT_RULE_ITEMS)).rejects.toThrow("قوانین تغییری نکرده است");
    await expect(saveRuleSet(db, admin.id, [rule("x", "")])).rejects.toMatchObject({ index: 0 });

    const [jy, jm, jd] = dayKeyToJalali(tehranDayKey());
    const today = `${jy}-${String(jm).padStart(2, "0")}-${String(jd).padStart(2, "0")}`;
    const first = await saveRuleSet(db, admin.id, [heading("h", "معامله"), rule("a", "!!کپی‌ترید ممنوع است.!!", { important: true, bold: true, color: "red" })]);
    expect(first.version).not.toBe(TERMS_VERSION);
    expect(first.version.startsWith(today)).toBe(true);
    const second = await saveRuleSet(db, admin.id, [rule("a", "**کپی‌ترید** ممنوع است.", { place: "purchase" })]);
    expect(second.version).not.toBe(first.version);
    expect(second.version.startsWith(today)).toBe(true);

    const now = await getRuleSet(db);
    expect(now).toMatchObject({ version: second.version, savedBy: "مدیر" });
    expect(now.items).toEqual([rule("a", "**کپی‌ترید** ممنوع است.", { place: "purchase", scope: "all" })]);
    expect((await listRuleVersions(db)).map((v) => v.version)).toEqual([second.version, first.version]);

    await expect(
      purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20", termsVersion: first.version }, { deliver: "manual" }),
    ).rejects.toThrow("قوانین همین حالا به‌روز شد");
    const { order } = await purchaseChallenge(db, { userId: trader.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20", termsVersion: second.version }, { deliver: "manual" });
    expect(order.termsVersion).toBe(second.version);
  });
});

describe("the 30-second and 14-day rules", () => {
  const addRules = readFileSync("drizzle/0024_payout_cycle_short_trades.sql", "utf8").split("--> statement-breakpoint")[1];
  const ids = (items: RuleItem[]) => items.map((i) => i.id);

  it("are in the built-in rules", () => {
    expect(ids(DEFAULT_RULE_ITEMS)).toEqual(expect.arrayContaining(["r-short", "r-payout-cycle"]));
    expect(plainRuleText(DEFAULT_RULE_ITEMS.find((i) => i.id === "r-short")!.text)).toContain("کمتر از ۳۰ ثانیه");
  });

  it("join a set the admin saved, as a new version, after the news and first-payout rules", async () => {
    const before = LEGACY.filter((i) => i.id !== "r-short" && i.id !== "r-payout-cycle");
    await db.insert(ruleSets).values({ version: "1405-08-30-test", items: JSON.stringify(before), createdAt: new Date() });
    await db.run(sql.raw(addRules));
    const now = await getRuleSet(db);
    expect(now.version).toMatch(/^1405-09-01/);
    expect(now.items).toEqual(forEveryKind(LEGACY));
    const count = (await db.select().from(ruleSets)).length;
    await db.run(sql.raw(addRules));
    expect((await db.select().from(ruleSets)).length).toBe(count);
  });
});

describe("rules by kind of challenge (migration 0031)", () => {
  const addKinds = readFileSync("drizzle/0031_rules_by_challenge.sql", "utf8");

  it("mark a saved set's two-phase rules and add the target challenge's rules, as a new version, once", async () => {
    await db.insert(ruleSets).values({ version: "1405-09-10-test", items: JSON.stringify(LEGACY), createdAt: new Date() });
    await db.run(sql.raw(addKinds));
    const now = await getRuleSet(db);
    expect(now.version).toMatch(/^1405-09-12/);
    expect(now.items).toEqual(DEFAULT_RULE_ITEMS);
    const count = (await db.select().from(ruleSets)).length;
    await db.run(sql.raw(addKinds));
    expect((await db.select().from(ruleSets)).length).toBe(count);
  });

  it("keep a rule the admin wrote, for every kind, and put the target trading rules last when the short-trade rule is gone", async () => {
    const mine = [heading("h-x", "قوانین من"), rule("r-mine", "قانون نوشته مدیر"), rule("r-daily", "حد ضرر روزانه به متن مدیر")];
    await db.insert(ruleSets).values({ version: "1405-09-11-test", items: JSON.stringify(mine), createdAt: new Date() });
    await db.run(sql.raw(addKinds));
    const now = await getRuleSet(db);
    expect(now.items.map((i) => i.id)).toEqual([
      ...DEFAULT_RULE_ITEMS.slice(0, 9).map((i) => i.id),
      "h-x",
      "r-mine",
      "r-daily",
      "r-t-news",
      "r-t-short",
      "r-t-hedge",
    ]);
    expect(now.items.find((i) => i.id === "r-mine")).toMatchObject({ scope: "all" });
    expect(now.items.find((i) => i.id === "r-daily")).toMatchObject({ scope: "challenge", text: "حد ضرر روزانه به متن مدیر" });
  });
});
