import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { db } from "@/server/db";
import { plans, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { assignCredentials } from "@/server/services/accounts";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine, type EngineEvent } from "@/server/trading/engine";
import { TradingSettings } from "@/server/trading/settings";
import { leaderFeeds, type FeedFrame } from "@/server/cluster/feed";
import { allow } from "@/server/rate-limit";

const clock = Date.UTC(2026, 9, 7, 10, 0);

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

let seq = 0;
async function activeAccount() {
  seq++;
  const [user] = await db.insert(users).values({ name: `f${seq}`, email: `f${seq}@feed.test`, passwordHash: "x" }).returning();
  const [admin] = await db.insert(users).values({ name: `fa${seq}`, email: `fa${seq}@feed.test`, passwordHash: "x", role: "admin" }).returning();
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش", accountSize: 10_000, priceCents: 8_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 })
    .returning();
  const { account } = await purchaseChallenge(db, { userId: user.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" });
  await assignCredentials(db, { accountId: account.id, adminId: admin.id, login: `7${String(seq).padStart(7, "0")}`, password: "pw-1234", server: "GreenCapital-Live" });
  return account.id;
}

function leader() {
  const hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
  const settings = new TradingSettings();
  const engine = new TradingEngine(hub, db, () => clock, settings);
  hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
  for (const [symbol, bid] of [["EURUSD", 1.1], ["USDJPY", 150], ["EURJPY", 165]] as const) hub.push({ symbol, bid, ask: bid * 1.00002, time: clock });
  const p = { hub, engine, settings, ready: Promise.resolve() };
  (globalThis as unknown as { __sabzinehPlatform?: unknown }).__sabzinehPlatform = p;
  return p;
}

function reader(res: Response) {
  const r = res.body!.getReader();
  const dec = new TextDecoder();
  const frames: FeedFrame[] = [];
  let buf = "";
  let ended = false;
  void (async () => {
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
        frames.push(JSON.parse(buf.slice(0, i)));
        buf = buf.slice(i + 1);
      }
    }
    ended = true;
  })();
  const until = async <T>(find: () => T | undefined, ms = 2_000): Promise<T> => {
    const end = Date.now() + ms;
    for (;;) {
      const hit = find();
      if (hit !== undefined) return hit;
      if (Date.now() > end) throw new Error("timed out waiting for the feed");
      await new Promise((res) => setTimeout(res, 10));
    }
  };
  return { frames, until, ended: () => ended, cancel: () => r.cancel() };
}

afterEach(() => {
  delete (globalThis as unknown as { __sabzinehPlatform?: unknown }).__sabzinehPlatform;
});

describe("the leader's live feed to the other servers", () => {
  it("sends every price, then the accounts a server follows: their snapshots once per change and their notices", async () => {
    const p = leader();
    const accountId = await activeAccount();
    const feed = reader(leaderFeeds().open(p, null));

    const hello = await feed.until(() => feed.frames.find((f): f is Extract<FeedFrame, { t: "hello" }> => f.t === "hello"));
    expect(hello.quotes.map((q) => q.symbol).sort()).toEqual(["EURJPY", "EURUSD", "USDJPY"]);
    expect(hello.costs.EURUSD).toBeTypeOf("number");
    expect(hello.bars.EURUSD).toBeDefined();

    p.hub.push({ symbol: "EURUSD", bid: 1.1005, ask: 1.1006, time: clock + 1000 });
    const q = await feed.until(() => feed.frames.find((f): f is Extract<FeedFrame, { t: "q" }> => f.t === "q" && f.q.some((x) => x.bid === 1.1005)));
    expect(q.b.EURUSD.close).toBe(1.1005);

    expect(feed.frames.some((f) => f.t === "a")).toBe(false);
    expect(leaderFeeds().sync({ conn: "someone-else", accounts: [accountId], high: [], low: [] })).toBe(false);
    expect(leaderFeeds().sync({ conn: hello.conn, accounts: [accountId], high: ["EURUSD"], low: ["XAUUSD"] })).toBe(true);
    const first = await feed.until(() => feed.frames.find((f): f is Extract<FeedFrame, { t: "a" }> => f.t === "a" && f.id === accountId));
    expect(first.s.positions).toHaveLength(0);

    await p.engine.placePending(accountId, { symbol: "EURUSD", type: "buy_limit", volume: 0.1, price: 1.1 });
    p.hub.push({ symbol: "EURUSD", bid: 1.0995, ask: 1.0996, time: clock + 1500 });
    const notice = await feed.until(() => feed.frames.find((f): f is Extract<FeedFrame, { t: "n" }> => f.t === "n" && f.id === accountId));
    expect(notice.text).toContain("EURUSD");
    const after = await feed.until(() => feed.frames.find((f): f is Extract<FeedFrame, { t: "a" }> => f.t === "a" && f.s.positions.length === 1));
    expect(after.s.rev).toBeGreaterThan(first.s.rev);

    expect(leaderFeeds().sync({ conn: hello.conn, accounts: [], high: [], low: [] })).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    const count = feed.frames.filter((f) => f.t === "a").length;
    p.hub.push({ symbol: "EURUSD", bid: 1.101, ask: 1.1011, time: clock + 2000 });
    await new Promise((r) => setTimeout(r, 400));
    expect(feed.frames.filter((f) => f.t === "a").length).toBe(count);

    delete (globalThis as unknown as { __sabzinehPlatform?: unknown }).__sabzinehPlatform;
    await feed.until(() => (feed.ended() ? true : undefined));
  });
});

describe("the engine on a conversion pair's price", () => {
  it("looks at the accounts holding a symbol it converts, and not at the others", async () => {
    const p = leader();
    const yen = await activeAccount();
    const dollar = await activeAccount();
    await p.engine.placeMarket(yen, { symbol: "EURJPY", side: "buy", volume: 0.1 });
    await p.engine.placeMarket(dollar, { symbol: "EURUSD", side: "buy", volume: 0.1 });
    const seen: string[] = [];
    const record = (e: EngineEvent) => e.type === "account" && seen.push(e.accountId);
    p.engine.subscribe(yen, record);
    p.engine.subscribe(dollar, record);
    p.hub.push({ symbol: "USDJPY", bid: 149, ask: 149.003, time: clock + 1000 });
    expect(seen).toEqual([yen]);
  });
});

describe("rate limits", () => {
  it("count in this process when not started by npm start on several cores", async () => {
    const key = `t:${Math.random()}`;
    expect(await allow(key, 2, 60_000)).toBe(true);
    expect(await allow(key, 2, 60_000)).toBe(true);
    expect(await allow(key, 2, 60_000)).toBe(false);
  });
});
