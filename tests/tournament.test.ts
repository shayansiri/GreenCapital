import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, fraudAlerts, fraudAlertUsers, orders, plans, positions, siteSettings, tournamentEntries, tournaments, tradingAccounts, users } from "@/server/db/schema";
import {
  allocatePrizes,
  checkCriteria,
  computeMetrics,
  criteriaRows,
  DEFAULT_RULES,
  isOn,
  NUMBER_CRITERIA,
  parseRules,
  profitFactorOf,
  rankEntries,
  splitPool,
  type Criteria,
  type Metrics,
  type TournamentRules,
} from "@/lib/tournament";
import {
  computeStandings,
  disqualifyEntry,
  finalizeTournament,
  joinTournament,
  markPrizePaid,
  newTournamentDefaults,
  openTournament,
  parseResults,
  publishResults,
  reinstateEntry,
  retryState,
  retryTournament,
  saveTournament,
  setPrizeWallet,
  type TournamentInput,
} from "@/server/services/tournaments";
import { listPlans } from "@/server/services/plans";
import { getJackpotVisibility, JACKPOT_SOON_MESSAGE, setJackpotComingSoon } from "@/server/services/jackpot-visibility";
import { listUserAccounts, markFailed } from "@/server/services/accounts";
import { listOrders } from "@/server/services/orders";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine } from "@/server/trading/engine";


const NONE: Criteria = {
  minProfitPct: null,
  minTrades: null,
  maxDrawdownPct: null,
  maxDailyDrawdownPct: null,
  minProfitFactor: null,
  minTradingDays: null,
  maxTrailingDrawdownPct: null,
  maxRiskPerTradePct: null,
  requireClean: false,
  off: [],
};

function metrics(profitPct: number, extra: Partial<Metrics> = {}): Metrics {
  return {
    startCents: 10_000_00,
    valueCents: Math.round(10_000_00 * (1 + profitPct / 100)),
    profitCents: Math.round(10_000_00 * (profitPct / 100)),
    profitPct,
    trades: 30,
    wins: 20,
    profitFactor: 2,
    tradingDays: 12,
    maxDrawdownPct: 2,
    maxDailyDrawdownPct: 1,
    maxTrailingDrawdownPct: 2,
    maxRiskPct: 0.5,
    flagged: false,
    ...extra,
  };
}

function field(profits: number[], rules: TournamentRules, trades: number[] = []) {
  return rankEntries(
    profits.map((p, i) => ({ entry: { id: `e${i + 1}` }, metrics: metrics(p, { trades: trades[i] ?? 30 }) })),
    rules,
  );
}

const rules = (over: Partial<TournamentRules> = {}): TournamentRules => ({
  ...DEFAULT_RULES,
  jackpot: { ...NONE, minProfitPct: 50 },
  secondary: { ...NONE, minProfitPct: 5, minTrades: 20 },
  ...over,
});

describe("Trade Jackpot prizes", () => {
  it("splits a $1,950 secondary pool 40/30/20/10 between ranks 2 to 5", () => {
    expect(splitPool(1950_00, [40, 30, 20, 10])).toEqual([780_00, 585_00, 390_00, 195_00]);
    const a = allocatePrizes(field([30, 20, 15, 10, 8, 6], rules()), rules(), { jackpotCents: 10_000_00, secondaryCents: 1950_00 });
    expect(a.awards.map((w) => [w.rank, w.entryId, w.prizeCents])).toEqual([
      [1, "e1", 0],
      [2, "e2", 780_00],
      [3, "e3", 585_00],
      [4, "e4", 390_00],
      [5, "e5", 195_00],
    ]);
    expect(a.rolloverJackpotCents).toBe(10_000_00);
    expect(a.rolloverSecondaryCents).toBe(0);
  });

  it("pays the Jackpot only to a rank 1 who meets its conditions, never mixed with the side pool", () => {
    const a = allocatePrizes(field([60, 20, 15, 10, 8], rules()), rules(), { jackpotCents: 10_000_00, secondaryCents: 1000_00 });
    expect(a.awards[0]).toMatchObject({ rank: 1, entryId: "e1", prizeCents: 10_000_00, kind: "jackpot" });
    expect(a.awards.filter((w) => w.entryId === "e1")).toHaveLength(1);
    expect(a.rolloverJackpotCents).toBe(0);
    expect(a.paidCents).toBe(11_000_00);
  });

  it("passes an unqualified rank's share to the next rank, and what the last rank cannot take carries over", () => {
    const r = rules();
    const a = allocatePrizes(field([30, 20, 15, 10, 8], r, [30, 30, 5, 30, 5]), r, { jackpotCents: 0, secondaryCents: 1950_00 });
    expect(a.awards.slice(1).map((w) => [w.rank, w.prizeCents, w.passedCents])).toEqual([
      [2, 780_00, 0],
      [3, 0, 585_00],
      [4, 585_00 + 390_00, 0],
      [5, 0, 195_00],
    ]);
    expect(a.rolloverSecondaryCents).toBe(195_00);
  });

  it("carries the whole side pool over when nobody from rank 2 down qualifies, and pays the ranks that do when the Jackpot is not won", () => {
    const r = rules();
    const none = allocatePrizes(field([30, 3, 2, 1, 0], r), r, { jackpotCents: 5000_00, secondaryCents: 1950_00 });
    expect(none.paidCents).toBe(0);
    expect(none.rolloverSecondaryCents).toBe(1950_00);
    expect(none.rolloverJackpotCents).toBe(5000_00);
  });

  it("carries an unqualified share over instead when the admin chooses so, and treats empty ranks as unqualified", () => {
    const r = rules({ unqualifiedPolicy: "rollover" });
    const a = allocatePrizes(field([30, 20, 15], r, [30, 30, 5]), r, { jackpotCents: 0, secondaryCents: 1000_00 });
    expect(a.awards.slice(1).map((w) => [w.rank, w.entryId, w.prizeCents])).toEqual([
      [2, "e2", 400_00],
      [3, "e3", 0],
      [4, null, 0],
      [5, null, 0],
    ]);
    expect(a.rolloverSecondaryCents).toBe(600_00);
  });

  it("has no non-cash prizes unless the admin writes some, and gives them only to qualified ranks unless the admin says otherwise", () => {
    expect(DEFAULT_RULES.perks).toEqual([]);
    expect(allocatePrizes(field([30, 20, 15, 10], rules()), rules(), { jackpotCents: 0, secondaryCents: 100_00 }).awards.map((w) => w.perk)).toEqual([null, null, null, null, null]);
    const perks = ["جایزه ۲", "جایزه ۳", "جایزه ۴", "جایزه ۵"];
    const r = rules({ perks });
    const a = allocatePrizes(field([30, 20, 15, 10], r, [30, 30, 5, 30]), r, { jackpotCents: 0, secondaryCents: 0 });
    expect(a.awards.slice(1).map((w) => w.perk)).toEqual([perks[0], null, perks[2], null]);
    const loose = { ...r, perksNeedQualification: false };
    expect(allocatePrizes(field([30, 20, 15, 10], loose, [30, 30, 5, 30]), loose, { jackpotCents: 0, secondaryCents: 0 }).awards[2].perk).toBe(perks[1]);
  });

  it("checks a trailing drawdown, skips a switched-off condition, and leaves new conditions off in older tournaments", () => {
    const c: Criteria = { ...DEFAULT_RULES.secondary };
    expect(c.maxTrailingDrawdownPct).toBe(10);
    const deep = metrics(8, { maxTrailingDrawdownPct: 12.5 });
    expect(checkCriteria(deep, c).filter((x) => !x.ok).map((x) => x.key)).toEqual(["maxTrailingDrawdownPct"]);
    const off: Criteria = { ...c, off: ["maxTrailingDrawdownPct", "minTrades"], requireClean: false };
    expect(checkCriteria(deep, off).every((x) => x.ok)).toBe(true);
    expect(criteriaRows(off).map((r) => r.key)).not.toContain("maxTrailingDrawdownPct");
    expect(criteriaRows(off).map((r) => r.key)).not.toContain("requireClean");
    expect(off.maxTrailingDrawdownPct).toBe(10);
    const old = parseRules(JSON.stringify({ jackpot: { minProfitPct: 20, minTrades: 40, requireClean: true }, secondarySplits: [100] }));
    expect(old.jackpot.maxTrailingDrawdownPct).toBeNull();
    expect(isOn(old.jackpot, "maxTrailingDrawdownPct")).toBe(false);
    expect(isOn(old.jackpot, "minProfitPct")).toBe(true);
    expect(old.jackpot.off).toEqual([]);
  });

  it("checks each condition and ranks by profit, then the smaller drawdown", () => {
    const m = metrics(6, { trades: 19, profitFactor: 1.6, maxRiskPct: 1.2, flagged: true });
    const failed = checkCriteria(m, DEFAULT_RULES.secondary).filter((c) => !c.ok).map((c) => c.key);
    expect(failed).toEqual(["minTrades", "maxRiskPerTradePct", "requireClean"]);
    expect(profitFactorOf([300, -100, -50])).toBe(2);
    expect(profitFactorOf([300])).toBe(Infinity);
    expect(profitFactorOf([])).toBe(0);
    const ranked = rankEntries(
      [
        { entry: { id: "a" }, metrics: metrics(10, { maxDrawdownPct: 5 }) },
        { entry: { id: "b" }, metrics: metrics(10, { maxDrawdownPct: 3 }) },
        { entry: { id: "c" }, metrics: metrics(12) },
      ],
      DEFAULT_RULES,
    );
    expect(ranked.map((s) => s.entry.id)).toEqual(["c", "b", "a"]);
  });

  it("measures risk per trade from the worst point of each trade", () => {
    const m = computeMetrics({
      startCents: 10_000_00,
      valueCents: 10_500_00,
      trades: [
        { netCents: 300_00, worstCents: -80_00 },
        { netCents: -50_00, worstCents: -120_00 },
      ],
      openWorstCents: [-30_00],
      tradingDays: 2,
      maxDrawdownBp: 150,
      maxDailyDrawdownBp: 90,
      flagged: false,
    });
    expect(m.maxRiskPct).toBeCloseTo(1.2);
    expect(m.profitPct).toBe(5);
    expect(m.maxDrawdownPct).toBe(1.5);
    expect(m.profitFactor).toBe(6);
  });
});


let clock = Date.UTC(2026, 9, 7, 10, 0);
const now = () => clock;
const HOUR = 3_600_000;

function quietFeed(): Feed {
  return {
    id: "dukascopy",
    live: true,
    supports: () => true,
    setSymbols: () => {},
    onQuote: () => {},
    history: async () => [],
    status: () => ({ id: "dukascopy", connected: true, lastTickAt: null, error: null }),
    stop: () => {},
  };
}

let hub: MarketHub;
let engine: TradingEngine;
const quote = (symbol: string, bid: number, ask: number) => hub.push({ symbol, bid, ask, time: clock } satisfies Quote);

beforeEach(() => {
  hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
  engine = new TradingEngine(hub, db, now);
  hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
});

let seq = 0;
async function user(role: "user" | "admin" = "user") {
  seq++;
  const [u] = await db.insert(users).values({ name: `علی رضایی${seq}`, email: `t${seq}@tour.test`, passwordHash: "x", role }).returning();
  return u;
}

function only(values: Partial<Record<(typeof NUMBER_CRITERIA)[number], string>>) {
  const out: Record<string, unknown> = { requireClean: true, off: NUMBER_CRITERIA.filter((k) => !(k in values)) };
  for (const k of NUMBER_CRITERIA) out[k] = values[k] ?? "";
  return out;
}

function input(over: Partial<TournamentInput> = {}): TournamentInput {
  return {
    name: "Trade Jackpot آبان",
    description: "",
    startsAt: new Date(clock + HOUR),
    endsAt: new Date(clock + 48 * HOUR),
    registrationEndsAt: null,
    startingBalance: "10000",
    leverage: "1:100",
    entryFee: "50",
    maxEntries: "",
    jackpotBase: "5000",
    secondaryBase: "1000",
    jackpotCarry: "0",
    secondaryCarry: "0",
    jackpotFeePct: "20",
    secondaryFeePct: "30",
    carriedFromId: null,
    rules: {
      jackpot: only({ minProfitPct: "50" }),
      secondary: only({ maxRiskPerTradePct: "50" }),
      secondarySplits: ["40", "30", "20", "10"],
      perks: ["یک چالش ۵ هزار دلاری رایگان"],
      perksNeedQualification: true,
      unqualifiedPolicy: "next_rank",
      fraudPolicy: "open",
    },
    ...over,
  } as TournamentInput;
}

describe("Trade Jackpot tournament", async () => {
  const admin = await user("admin");

  it("checks the admin's numbers and freezes the competition once it opens", async () => {
    await expect(saveTournament(db, null, input({ rules: { ...input().rules, secondarySplits: ["40", "30", "20"] } }), admin.id)).rejects.toThrow(/۱۰۰/);
    await expect(saveTournament(db, null, input({ endsAt: new Date(clock) }), admin.id)).rejects.toThrow(/پایان/);
    const blank = { ...only({ minProfitPct: "50" }), off: [] };
    await expect(saveTournament(db, null, input({ rules: { ...input().rules, jackpot: blank } as unknown as TournamentInput["rules"] }), admin.id)).rejects.toThrow(/غیرفعال کنید/);
    const id = await saveTournament(db, null, input(), admin.id);
    await saveTournament(db, id, input({ entryFee: "40" }), admin.id);
    await openTournament(db, id, admin.id, new Date(clock));
    await expect(saveTournament(db, id, input({ entryFee: "40", rules: { ...input().rules, secondarySplits: ["50", "30", "10", "10"] } }), admin.id)).rejects.toThrow(/تغییر نمی‌کند/);
    await expect(saveTournament(db, id, input({ entryFee: "40", jackpotBase: "4000" }), admin.id)).rejects.toThrow(/بیشتر/);
    await saveTournament(db, id, input({ entryFee: "40", jackpotBase: "6000", name: "Trade Jackpot آبان ۱۴۰۵" }), admin.id);
    const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
    expect(t).toMatchObject({ jackpotBaseCents: 6000_00, entryFeeCents: 40_00, name: "Trade Jackpot آبان ۱۴۰۵" });
  });

  it("runs a tournament: entry, trading window, drawdown and risk tracking, closing at the end, results, prizes, carry-over", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    const id = await saveTournament(db, null, input(), admin.id);
    await openTournament(db, id, admin.id, new Date(clock));

    const traders = [await user(), await user(), await user()];
    const accounts: string[] = [];
    for (const t of traders) {
      const r = await joinTournament(db, { userId: t.id, tournamentId: id, acceptRules: true, paymentMethod: "usdt_trc20" }, {}, new Date(clock));
      expect(r.kind).toBe("paid");
      if (r.kind !== "paid") throw new Error();
      expect(r.account).toMatchObject({ phase: "tournament", status: "active", startingBalance: 10_000, balanceCents: 10_000_00 });
      expect(r.account.login).toMatch(/^T\d{7}$/);
      accounts.push(r.account.id);
    }
    await expect(joinTournament(db, { userId: traders[0].id, tournamentId: id, acceptRules: true, paymentMethod: "usdt_trc20" }, {}, new Date(clock))).rejects.toThrow(/قبلاً/);
    expect(await listUserAccounts(db, traders[0].id)).toHaveLength(0);
    expect((await listPlans(db)).some((p) => p.id === "tournament-plan")).toBe(false);
    expect((await listOrders(db, { userId: traders[0].id }))[0]).toMatchObject({ planName: "ورودی Trade Jackpot آبان", accountSize: 10_000, amountCents: 50_00 });

    quote("EURUSD", 1.1, 1.1001);
    await expect(engine.placeMarket(accounts[0], { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow(/شروع نشده/);

    clock += 2 * HOUR;
    quote("EURUSD", 1.1, 1.1001);
    const p0 = await engine.placeMarket(accounts[0], { symbol: "EURUSD", side: "buy", volume: 1 });
    await engine.placeMarket(accounts[1], { symbol: "EURUSD", side: "sell", volume: 0.5 });
    quote("EURUSD", 1.0921, 1.0922);
    let snap = await engine.snapshot(accounts[0]);
    expect(snap.tournament?.maxDrawdownPct).toBeCloseTo(8.05, 2);
    expect(snap.tournament?.maxDailyDrawdownPct).toBeCloseTo(8.05, 2);
    quote("EURUSD", 1.1401, 1.1402);
    snap = await engine.snapshot(accounts[0]);
    expect(snap.positions).toHaveLength(1);
    quote("EURUSD", 1.1201, 1.1202);
    snap = await engine.snapshot(accounts[0]);
    expect(snap.tournament?.maxTrailingDrawdownPct).toBeCloseTo(14.29, 2);
    expect(snap.tournament?.maxDrawdownPct).toBeCloseTo(8.05, 2);
    await engine.closePosition(accounts[0], p0.id);

    await engine.placeMarket(accounts[2], { symbol: "EURUSD", side: "buy", volume: 0.1 });
    clock += 48 * HOUR;
    await expect(engine.placeMarket(accounts[0], { symbol: "EURUSD", side: "buy", volume: 1 })).rejects.toThrow(/پایان/);
    await expect(finalizeTournament(db, id, admin.id, new Date(clock))).rejects.toThrow(/باز/);
    await engine.sync();
    await engine.flush();
    const [left] = await db.select().from(positions).where(eq(positions.accountId, accounts[2]));
    expect(left).toMatchObject({ status: "closed", closeReason: "tournament_end" });

    const [closed] = await db.select().from(positions).where(eq(positions.id, p0.id));
    expect(closed.worstCents).toBe(-800_00);

    const results = await finalizeTournament(db, id, admin.id, new Date(clock));
    expect(results.pools).toEqual({ jackpotCents: 5000_00 + 30_00, secondaryCents: 1000_00 + 45_00 });
    expect(results.rows.map((r) => r.accountId)).toEqual([accounts[0], accounts[2], accounts[1]]);
    expect(results.rows[0].metrics.maxTrailingDrawdownPct).toBeCloseTo(14.29, 2);
    expect(results.allocation.awards[0]).toMatchObject({ entryId: results.rows[0].entryId, prizeCents: 0 });
    expect(results.allocation.awards[1]).toMatchObject({ rank: 2, prizeCents: 418_00, perk: "یک چالش ۵ هزار دلاری رایگان" });

    await disqualifyEntry(db, { entryId: results.rows[1].entryId, reason: "معامله با حساب دیگر", adminId: admin.id });
    const again = await finalizeTournament(db, id, admin.id, new Date(clock));
    expect(again.rows.find((r) => r.entryId === results.rows[1].entryId)).toMatchObject({ status: "disqualified", rank: null });
    expect(again.allocation.awards[1]).toMatchObject({ entryId: results.rows[2].entryId });

    await publishResults(db, id, admin.id, new Date(clock));
    const [winner] = await db.select().from(tournamentEntries).where(eq(tournamentEntries.id, again.rows[1].entryId));
    expect(winner).toMatchObject({ rank: 2, payoutStatus: "pending" });
    expect(winner.prizeCents).toBe(again.allocation.awards[1].prizeCents);
    const [acc] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, accounts[0]));
    expect(acc.status).toBe("closed");

    await expect(setPrizeWallet(db, { userId: winner.userId, entryId: winner.id, method: "usdt_trc20", address: "nope" })).rejects.toThrow(/معتبر/);
    await setPrizeWallet(db, { userId: winner.userId, entryId: winner.id, method: "usdt_trc20", address: "T" + "1".repeat(33) });
    await markPrizePaid(db, { entryId: winner.id, reference: "tx-1", adminId: admin.id });
    expect((await db.select().from(tournamentEntries).where(eq(tournamentEntries.id, winner.id)))[0].payoutStatus).toBe("paid");

    const defaults = await newTournamentDefaults(db, new Date(clock));
    const published = parseResults((await db.select().from(tournaments).where(eq(tournaments.id, id)))[0].results)!;
    expect(defaults.carry).toMatchObject({ fromId: id, jackpotCents: published.allocation.rolloverJackpotCents });
    expect(defaults.carry!.jackpotCents).toBe(5030_00);
  });

  it("counts a fraud finding against a trader and keeps a free tournament free", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    const id = await saveTournament(db, null, input({ entryFee: "0", jackpotFeePct: "0", secondaryFeePct: "0" }), admin.id);
    await openTournament(db, id, admin.id, new Date(clock));
    const t = await user();
    const r = await joinTournament(db, { userId: t.id, tournamentId: id, acceptRules: true, paymentMethod: "" }, {}, new Date(clock));
    expect(r.kind).toBe("paid");
    const [order] = await db.select().from(orders).where(eq(orders.id, r.order.id));
    expect(order).toMatchObject({ status: "paid", amountCents: 0 });

    const [tour] = await db.select().from(tournaments).where(eq(tournaments.id, id));
    expect((await computeStandings(db, tour)).rows[0].secondaryOk).toBe(true);
    const at = new Date(clock);
    const [alert] = await db
      .insert(fraudAlerts)
      .values({ kind: "shared_device", severity: "high", key: `k-${t.id}`, title: "x", firstSeenAt: at, lastSeenAt: at })
      .returning();
    await db.insert(fraudAlertUsers).values({ alertId: alert.id, userId: t.id });
    const row = (await computeStandings(db, tour)).rows[0];
    expect(row.metrics.flagged).toBe(true);
    expect(row.secondaryOk).toBe(false);
    await db.update(fraudAlerts).set({ status: "dismissed" }).where(eq(fraudAlerts.id, alert.id));
    expect((await computeStandings(db, tour)).rows[0].secondaryOk).toBe(true);
  });
});

describe("removing Trade Lab prizes (migration 0017)", () => {
  it("clears the Trade Lab prizes a tournament saved and keeps the admin's other prize texts", async () => {
    const rules = {
      ...DEFAULT_RULES,
      perks: ["اشتراک ۳ ماهه Trade Lab", "یک چالش رایگان", "اشتراک ۱ ماهه Trade Lab", ""],
    };
    const results = {
      computedAt: 0,
      feesCents: 0,
      pools: { jackpotCents: 0, secondaryCents: 0 },
      allocation: {
        awards: [
          { rank: 1, kind: "jackpot", entryId: null, qualified: false, shareCents: 0, prizeCents: 0, perk: null, passedCents: 0 },
          { rank: 2, kind: "secondary", entryId: "e2", qualified: true, shareCents: 1, prizeCents: 1, perk: "اشتراک ۳ ماهه Trade Lab", passedCents: 0 },
          { rank: 3, kind: "secondary", entryId: "e3", qualified: true, shareCents: 1, prizeCents: 1, perk: "یک چالش رایگان", passedCents: 0 },
        ],
        rolloverJackpotCents: 0,
        rolloverSecondaryCents: 0,
        paidCents: 2,
      },
      rows: [],
    };
    const [t] = await db
      .insert(tournaments)
      .values({ name: "قدیمی", startsAt: new Date(0), endsAt: new Date(1), startingBalance: 10_000, leverage: "1:100", rules: JSON.stringify(rules), results: JSON.stringify(results) })
      .returning();
    const sqlText = readFileSync(path.resolve(import.meta.dirname, "../drizzle/0017_remove_trade_lab.sql"), "utf8");
    for (const statement of sqlText.split("--> statement-breakpoint")) await db.run(sql.raw(statement));
    const [after] = await db.select().from(tournaments).where(eq(tournaments.id, t.id));
    expect(JSON.parse(after.rules).perks).toEqual(["", "یک چالش رایگان", "", ""]);
    expect(parseRules(after.rules).secondarySplits).toEqual(DEFAULT_RULES.secondarySplits);
    expect(parseResults(after.results)!.allocation.awards.map((a) => a.perk)).toEqual([null, null, "یک چالش رایگان"]);
  });
});

describe("early-bird challenge for the first registrations", async () => {
  const admin = await user("admin");
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش ۲۵ هزار دلاری", accountSize: 25_000, priceCents: 19_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
    .returning();
  const withOffer = (count: string, planId: string | null) => input({ rules: { ...input().rules, earlyBonus: { count, planId } } as TournamentInput["rules"] });

  it("needs a challenge to give, and keeps its size and name with the rules", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    await expect(saveTournament(db, null, withOffer("3", null), admin.id)).rejects.toThrow(/بالانس حساب چالش/);
    await expect(saveTournament(db, null, withOffer("3", "tournament-plan"), admin.id)).rejects.toThrow(/پیدا نشد/);
    const id = await saveTournament(db, null, withOffer("3", plan.id), admin.id);
    const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
    expect(JSON.parse(t.rules).earlyBonus).toEqual({ count: 3, planId: plan.id, accountSize: 25_000, planName: "چالش ۲۵ هزار دلاری" });
    const plain = await saveTournament(db, null, withOffer("0", plan.id), admin.id);
    const [p] = await db.select().from(tournaments).where(eq(tournaments.id, plain));
    expect(JSON.parse(p.rules).earlyBonus.count).toBe(0);
    await openTournament(db, id, admin.id, new Date(clock));
    await expect(saveTournament(db, id, withOffer("5", plan.id), admin.id)).rejects.toThrow(/تغییر نمی‌کند/);
    await saveTournament(db, id, { ...withOffer("3", plan.id), name: "Trade Jackpot تازه" }, admin.id);
  });

  it("gives exactly the first registrations a two-phase challenge of that size, free", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    const id = await saveTournament(db, null, withOffer("2", plan.id), admin.id);
    await openTournament(db, id, admin.id, new Date(clock));
    const traders = [await user(), await user(), await user()];
    for (const t of traders) await joinTournament(db, { userId: t.id, tournamentId: id, acceptRules: true, paymentMethod: "usdt_trc20" }, {}, new Date(clock));

    const entries = await db.select().from(tournamentEntries).where(eq(tournamentEntries.tournamentId, id));
    const byUser = new Map(entries.map((e) => [e.userId, e]));
    expect(byUser.get(traders[0].id)!.bonusOrderId).toBeTruthy();
    expect(byUser.get(traders[1].id)!.bonusOrderId).toBeTruthy();
    expect(byUser.get(traders[2].id)!.bonusOrderId).toBeNull();

    const [order] = await db.select().from(orders).where(eq(orders.id, byUser.get(traders[0].id)!.bonusOrderId!));
    expect(order).toMatchObject({ userId: traders[0].id, planId: plan.id, amountCents: 0, status: "paid", paymentMethod: "tournament_bonus" });
    expect(JSON.parse(order.rulesSnapshot)).toMatchObject({ accountSize: 25_000, phase1Target: 8, phase2Target: 5 });
    const challenges = await listUserAccounts(db, traders[0].id);
    expect(challenges).toHaveLength(1);
    expect(challenges[0]).toMatchObject({ phase: "phase1", status: "awaiting_credentials", startingBalance: 25_000, orderId: order.id });
    expect(await listUserAccounts(db, traders[2].id)).toHaveLength(0);
  });

  it("delivers it at once when Phase 1 is delivered automatically", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    await db.update(siteSettings).set({ value: JSON.stringify({ autoPhase1: true }) }).where(eq(siteSettings.key, "delivery"));
    try {
      const id = await saveTournament(db, null, withOffer("1", plan.id), admin.id);
      await openTournament(db, id, admin.id, new Date(clock));
      const t = await user();
      await joinTournament(db, { userId: t.id, tournamentId: id, acceptRules: true, paymentMethod: "usdt_trc20" }, {}, new Date(clock));
      const [challenge] = await listUserAccounts(db, t.id);
      expect(challenge).toMatchObject({ phase: "phase1", status: "active", startingBalance: 25_000 });
      expect(challenge.login).toBeTruthy();
    } finally {
      await db.update(siteSettings).set({ value: JSON.stringify({ autoPhase1: false }) }).where(eq(siteSettings.key, "delivery"));
    }
  });
});

describe("loss limits and retries", async () => {
  const admin = await user("admin");
  const withLimits = (dailyPct: string, totalPct: string, retries: string, over: Partial<TournamentInput> = {}) =>
    input({ entryFee: "0", jackpotFeePct: "0", secondaryFeePct: "0", ...over, rules: { ...input().rules, lossLimits: { dailyPct, totalPct }, retries } as TournamentInput["rules"] });

  it("checks the limits and the retries, and freezes them once the tournament opens", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    await expect(saveTournament(db, null, withLimits("10", "5", "1"), admin.id)).rejects.toThrow(/روزانه نمی‌تواند/);
    await expect(saveTournament(db, null, withLimits("0", "", "1"), admin.id)).rejects.toThrow(/بیشتر از ۰/);
    await expect(saveTournament(db, null, withLimits("", "120", "1"), admin.id)).rejects.toThrow(/حداکثر ۱۰۰/);
    await expect(saveTournament(db, null, withLimits("", "", "1.5"), admin.id)).rejects.toThrow(/عدد صحیح/);
    const id = await saveTournament(db, null, withLimits("۵", "10", "2"), admin.id);
    const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
    expect(parseRules(t.rules)).toMatchObject({ lossLimits: { dailyPct: 5, totalPct: 10 }, retries: 2 });
    const plain = await saveTournament(db, null, withLimits("", "", "0"), admin.id);
    const [p] = await db.select().from(tournaments).where(eq(tournaments.id, plain));
    expect(parseRules(p.rules)).toMatchObject({ lossLimits: { dailyPct: null, totalPct: null }, retries: 0 });

    await openTournament(db, id, admin.id, new Date(clock));
    await expect(saveTournament(db, id, withLimits("5", "10", "3"), admin.id)).rejects.toThrow(/تغییر نمی‌کند/);
    await expect(saveTournament(db, id, withLimits("6", "10", "2"), admin.id)).rejects.toThrow(/تغییر نمی‌کند/);
    await saveTournament(db, id, withLimits("5", "10", "2", { name: "Trade Jackpot با تلاش مجدد" }), admin.id);

    await openTournament(db, plain, admin.id, new Date(clock));
    const old = JSON.parse(p.rules);
    delete old.lossLimits;
    delete old.retries;
    await db.update(tournaments).set({ rules: JSON.stringify(old) }).where(eq(tournaments.id, plain));
    await saveTournament(db, plain, withLimits("", "", "0", { name: "دوره قدیمی" }), admin.id);
  });

  it("loses the account at the loss limit and lets the trader start again with a fresh one while the tournament runs", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    const id = await saveTournament(db, null, withLimits("5", "10", "1"), admin.id);
    await openTournament(db, id, admin.id, new Date(clock));
    const [ali, sara] = [await user(), await user()];
    const joined = await joinTournament(db, { userId: ali.id, tournamentId: id, acceptRules: true, paymentMethod: "" }, {}, new Date(clock));
    await joinTournament(db, { userId: sara.id, tournamentId: id, acceptRules: true, paymentMethod: "" }, {}, new Date(clock));
    if (joined.kind !== "paid") throw new Error();
    const first = joined.account.id;
    const [order] = await db.select().from(orders).where(eq(orders.id, joined.order.id));
    expect(JSON.parse(order.rulesSnapshot)).toMatchObject({ maxDailyLoss: 5, maxTotalLoss: 10 });
    await expect(retryTournament(db, { userId: ali.id, tournamentId: id }, new Date(clock))).rejects.toThrow(/از دست دادن/);

    clock += 2 * HOUR;
    quote("EURUSD", 1.1, 1.1001);
    await engine.placeMarket(first, { symbol: "EURUSD", side: "buy", volume: 1 });
    quote("EURUSD", 1.0941, 1.0942);
    await engine.flush();
    const [lost] = await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, first));
    expect(lost.status).toBe("failed");
    expect(lost.statusNote).toMatch(/حد ضرر روزانه/);
    expect((await db.select().from(positions).where(eq(positions.accountId, first)))[0].status).toBe("closed");

    let s = await computeStandings(db, (await db.select().from(tournaments).where(eq(tournaments.id, id)))[0]);
    const aliRow = () => s.rows.find((r) => r.userId === ali.id)!;
    expect(aliRow()).toMatchObject({ lost: true, rank: null, attempt: 1, jackpotOk: false, secondaryOk: false });
    expect(s.rows.find((r) => r.userId === sara.id)).toMatchObject({ rank: 1, lost: false });

    await expect(markFailed(db, { accountId: s.rows.find((r) => r.userId === sara.id)!.accountId!, adminId: admin.id, reason: "تست" })).rejects.toThrow(/رد صلاحیت/);

    const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
    const [entry] = await db.select().from(tournamentEntries).where(eq(tournamentEntries.id, aliRow().entryId));
    expect(retryState(t, entry, lost, new Date(clock))).toEqual({ allowed: true, left: 1 });
    expect(retryState(t, entry, lost, new Date(+t.endsAt)).reason).toMatch(/زمان برگزاری/);
    expect(retryState(t, { ...entry, status: "disqualified" }, lost, new Date(clock)).allowed).toBe(false);

    const fresh = await retryTournament(db, { userId: ali.id, tournamentId: id }, new Date(clock));
    expect(fresh).toMatchObject({ phase: "tournament", status: "active", startingBalance: 10_000, balanceCents: 10_000_00, maxDrawdownBp: 0, orderId: order.id });
    expect(fresh.id).not.toBe(first);
    expect(fresh.login).toMatch(/^T\d{7}$/);
    const [moved] = await db.select().from(tournamentEntries).where(eq(tournamentEntries.id, entry.id));
    expect(moved).toMatchObject({ accountId: fresh.id, retriesUsed: 1 });
    await expect(retryTournament(db, { userId: ali.id, tournamentId: id }, new Date(clock))).rejects.toThrow(/از دست دادن/);
    expect((await engine.snapshot(first)).tournament?.name).toBe(t.name);

    const p = await engine.placeMarket(fresh.id, { symbol: "EURUSD", side: "buy", volume: 1 });
    quote("EURUSD", 1.0962, 1.0963);
    await engine.closePosition(fresh.id, p.id);
    await engine.flush();
    s = await computeStandings(db, t);
    expect(aliRow()).toMatchObject({ rank: 1, attempt: 2, lost: false, accountId: fresh.id });
    expect(aliRow().metrics.profitPct).toBeCloseTo(1.95, 2);

    await engine.placeMarket(fresh.id, { symbol: "EURUSD", side: "buy", volume: 1 });
    quote("EURUSD", 1.087, 1.0871);
    await engine.flush();
    expect((await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, fresh.id)))[0].status).toBe("failed");
    await expect(retryTournament(db, { userId: ali.id, tournamentId: id }, new Date(clock))).rejects.toThrow(/تمام شده/);
    s = await computeStandings(db, t);
    expect(aliRow()).toMatchObject({ rank: null, lost: true, attempt: 2 });

    await disqualifyEntry(db, { entryId: entry.id, reason: "بررسی", adminId: admin.id });
    await reinstateEntry(db, { entryId: entry.id, adminId: admin.id });
    expect((await db.select().from(tradingAccounts).where(eq(tradingAccounts.id, fresh.id)))[0].status).toBe("failed");
  });

  it("has no retries unless the admin allows them", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    const id = await saveTournament(db, null, withLimits("", "", "0"), admin.id);
    await openTournament(db, id, admin.id, new Date(clock));
    const t = await user();
    const r = await joinTournament(db, { userId: t.id, tournamentId: id, acceptRules: true, paymentMethod: "" }, {}, new Date(clock));
    if (r.kind !== "paid") throw new Error();
    expect(JSON.parse((await db.select().from(orders).where(eq(orders.id, r.order.id)))[0].rulesSnapshot)).toMatchObject({ maxDailyLoss: 100, maxTotalLoss: 100 });
    await db.update(tradingAccounts).set({ status: "failed" }).where(eq(tradingAccounts.id, r.account.id));
    clock += 2 * HOUR;
    await expect(retryTournament(db, { userId: t.id, tournamentId: id }, new Date(clock))).rejects.toThrow(/تلاش مجدد ندارد/);
  });
});

describe("Trade Jackpot «به‌زودی»", async () => {
  const admin = await user("admin");

  it("is open until the admin makes it «به‌زودی»; then nobody can join or retry, and opening it again lets them", async () => {
    clock = Date.UTC(2026, 9, 7, 10, 0);
    expect(await getJackpotVisibility(db)).toEqual({ comingSoon: false });
    const id = await saveTournament(db, null, input({ entryFee: "0", jackpotFeePct: "0", secondaryFeePct: "0" }), admin.id);
    await openTournament(db, id, admin.id, new Date(clock));
    const trader = await user();
    const join = () => joinTournament(db, { userId: trader.id, tournamentId: id, acceptRules: true, paymentMethod: "" }, {}, new Date(clock));
    try {
      await setJackpotComingSoon(db, true, admin.id);
      expect(await getJackpotVisibility(db)).toEqual({ comingSoon: true });
      await expect(join()).rejects.toThrow(JACKPOT_SOON_MESSAGE);
      await expect(retryTournament(db, { userId: trader.id, tournamentId: id }, new Date(clock))).rejects.toThrow(JACKPOT_SOON_MESSAGE);
      expect(await db.select().from(tournamentEntries).where(eq(tournamentEntries.tournamentId, id))).toHaveLength(0);
      const [logged] = await db.select().from(activity).where(eq(activity.action, "jackpot.visibility"));
      expect(logged).toMatchObject({ actorId: admin.id, entityId: "jackpot" });
    } finally {
      await setJackpotComingSoon(db, false, admin.id);
    }
    expect(await getJackpotVisibility(db)).toEqual({ comingSoon: false });
    expect((await join()).kind).toBe("paid");
  });
});
