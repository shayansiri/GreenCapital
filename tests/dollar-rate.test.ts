import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { applyMarkup, fetchMarketToman, NOBITEX_STATS, readPath, WALLEX_MARKETS } from "@/server/dollar-rate";
import { rateDue, rateStale, refreshDollarRate } from "@/server/services/dollar-rate";
import { DEFAULT_RATE, getSiteSettings, paystarCredentials, saveSiteSettings, tetraminatorCredentials } from "@/server/services/site-settings";

function market(opts: { nobitexRial?: string | null; wallexToman?: string | null; custom?: unknown; down?: ("nobitex" | "wallex" | "custom")[] } = {}) {
  const asked: string[] = [];
  const fetchImpl = async (url: string) => {
    asked.push(url);
    const which = url === NOBITEX_STATS ? "nobitex" : url === WALLEX_MARKETS ? "wallex" : "custom";
    if (opts.down?.includes(which)) return new Response("busy", { status: 503 });
    if (which === "nobitex") {
      return Response.json({ status: "ok", stats: { "usdt-rls": opts.nobitexRial === null ? {} : { isClosed: false, bestSell: "1001000", bestBuy: "999000", latest: opts.nobitexRial ?? "1000000" } } });
    }
    if (which === "wallex") {
      return Response.json({ success: true, result: { symbols: { USDTTMN: { symbol: "USDTTMN", stats: { bidPrice: "100100", askPrice: "100300", lastPrice: opts.wallexToman ?? "100200" } } } } });
    }
    return Response.json(opts.custom ?? {});
  };
  return { fetchImpl, asked };
}

describe("reading the dollar from the market", () => {
  it("reads Nobitex in Rial and Wallex in Toman, and a custom source by its path and unit", async () => {
    expect(await fetchMarketToman("nobitex", { fetchImpl: market().fetchImpl })).toBe(100_000);
    expect(await fetchMarketToman("wallex", { fetchImpl: market().fetchImpl })).toBe(100_200);
    expect(await fetchMarketToman("nobitex", { fetchImpl: market({ nobitexRial: "" }).fetchImpl })).toBe(100_000);
    const custom = market({ custom: { data: { rates: [{ code: "usd", sell: "1,023,400" }] } } });
    expect(await fetchMarketToman("custom", { custom: { url: "https://prices.example/api", path: "data.rates[0].sell", unit: "rial" }, fetchImpl: custom.fetchImpl })).toBe(102_340);
    expect(readPath({ a: { "usdt-rls": { x: 1 } } }, "a.usdt-rls.x")).toBe(1);
  });

  it("refuses a missing or unbelievable price, and a source that is down", async () => {
    await expect(fetchMarketToman("nobitex", { fetchImpl: market({ nobitexRial: null }).fetchImpl })).rejects.toThrow(/پیدا نشد/);
    await expect(fetchMarketToman("wallex", { fetchImpl: market({ wallexToman: "12" }).fetchImpl })).rejects.toThrow(/باورپذیر/);
    await expect(fetchMarketToman("nobitex", { fetchImpl: market({ down: ["nobitex"] }).fetchImpl })).rejects.toThrow(/503/);
  });

  it("adds the admin's markup and rounds to 10 Toman", () => {
    expect(applyMarkup(100_237, 0)).toBe(100_240);
    expect(applyMarkup(100_000, 1.5)).toBe(101_500);
    expect(applyMarkup(100_000, -2)).toBe(98_000);
  });

  it("is due by the admin's interval, and stale after three of them", () => {
    const r = { ...DEFAULT_RATE, mode: "auto" as const, everyMinutes: 30, lastAt: 0 };
    expect(rateDue(r, 29 * 60_000)).toBe(false);
    expect(rateDue(r, 30 * 60_000)).toBe(true);
    expect(rateStale(r, 91 * 60_000)).toBe(true);
    expect(rateDue({ ...r, mode: "manual" }, 99 * 60_000)).toBe(false);
  });
});

describe("keeping the rate up to date", async () => {
  const [admin] = await db.insert(users).values({ name: "admin", email: "admin@rate.test", passwordHash: "x", role: "admin" }).returning();
  const save = (over: Partial<Parameters<typeof saveSiteSettings>[2]> = {}) =>
    saveSiteSettings(db, admin.id, { autoPhase1: true, demo: true, paystarEnabled: false, gatewayId: "", signKey: "", tomanPerUsd: 90_000, ...over });

  it("leaves a manual rate alone, and checks the admin's automatic settings", async () => {
    await save();
    expect(await refreshDollarRate(db, { fetchImpl: market().fetchImpl })).toMatchObject({ ok: false, skipped: true });
    expect((await getSiteSettings(db)).payments.tomanPerUsd).toBe(90_000);
    await expect(save({ rate: { mode: "auto", source: "custom", customUrl: "http://x.example", customPath: "a" } })).rejects.toThrow(/https/);
    await expect(save({ rate: { mode: "auto", everyMinutes: 1 } })).rejects.toThrow(/دقیقه/);
    await expect(save({ rate: { mode: "auto", markupPct: 80 } })).rejects.toThrow(/درصد/);
  });

  it("updates the rate the gateways use from the market, with the markup, and ignores a typed rate in automatic mode", async () => {
    await save({ rate: { mode: "auto", source: "nobitex", markupPct: 1 } });
    const r = await refreshDollarRate(db, { fetchImpl: market().fetchImpl, now: new Date(1_000) });
    expect(r).toEqual({ ok: true, rate: 101_000, market: 100_000, source: "nobitex" });
    const s = await getSiteSettings(db);
    expect(s.payments.tomanPerUsd).toBe(101_000);
    expect(s.payments.rate).toMatchObject({ lastAt: 1_000, lastMarket: 100_000, lastSource: "nobitex", lastError: null });
    await saveSiteSettings(db, admin.id, {
      autoPhase1: true,
      demo: true,
      paystarEnabled: true,
      gatewayId: "gw",
      signKey: "k",
      tomanPerUsd: 1,
      tetraminatorEnabled: true,
      tetraShopId: "257",
      tetraApiKey: "key",
    });
    const after = await getSiteSettings(db);
    expect(after.payments.tomanPerUsd).toBe(101_000);
    expect(paystarCredentials(after)?.tomanPerUsd).toBe(101_000);
    expect(tetraminatorCredentials(after)?.tomanPerUsd).toBe(101_000);
  });

  it("falls back to the other exchange, refuses a sudden jump unless the admin asks, and keeps the last rate when nothing works", async () => {
    const fallback = market({ down: ["nobitex"] });
    expect(await refreshDollarRate(db, { fetchImpl: fallback.fetchImpl })).toMatchObject({ ok: true, source: "wallex", market: 100_200 });
    expect(fallback.asked).toEqual([NOBITEX_STATS, WALLEX_MARKETS]);

    const jump = market({ nobitexRial: "1503000" });
    const refused = await refreshDollarRate(db, { fetchImpl: jump.fetchImpl, now: new Date(5_000) });
    expect(refused).toMatchObject({ ok: false, rate: 101_200 });
    expect((await getSiteSettings(db)).payments.rate).toMatchObject({ lastError: expect.stringContaining("20٪"), lastErrorAt: 5_000 });
    expect((await getSiteSettings(db)).payments.tomanPerUsd).toBe(101_200);
    expect(await refreshDollarRate(db, { fetchImpl: jump.fetchImpl, force: true })).toMatchObject({ ok: true, market: 150_300, rate: 151_800 });

    const down = await refreshDollarRate(db, { fetchImpl: market({ down: ["nobitex", "wallex"] }).fetchImpl, now: new Date(9_000) });
    expect(down).toMatchObject({ ok: false, rate: 151_800 });
    const s = await getSiteSettings(db);
    expect(s.payments.tomanPerUsd).toBe(151_800);
    expect(s.payments.rate.lastError).toContain("نوبیتکس");
    expect(s.payments.rate.lastError).toContain("والکس");
    expect(s.payments.rate.lastErrorAt).toBe(9_000);
  });
});
