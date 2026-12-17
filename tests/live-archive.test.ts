import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { LiveCandleArchive } from "@/server/trading/live-archive";
import { MarketHub } from "@/server/trading/market";
import type { Feed } from "@/server/trading/feeds/types";

const t0 = Date.UTC(2026, 10, 17, 10);
const bar = { time: t0, open: 1.1, high: 1.102, low: 1.098, close: 1.101 };

describe("durable live candles of many symbols", () => {
  it("keeps each symbol's candles apart, upserts the forming one and drops invalid ones", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archive-"));
    let store = await LiveCandleArchive.open(dir);
    try {
      store.put("EURUSD", bar);
      await store.flush();
      store.put("EURUSD", { ...bar, high: 1.105, close: 1.104 });
      store.put("EURUSD", { ...bar, time: t0 + 180_000 });
      store.put("GBPUSD", { ...bar, open: 1.3, high: 1.3, low: 1.3, close: 1.3 });
      store.put("GBPUSD", { ...bar, time: t0 + 60_000, close: NaN });
      store.put("GBPUSD", { ...bar, time: t0 + 61_000 });
      await store.close();
      store = await LiveCandleArchive.open(dir);
      const got = await store.load(0);
      expect(got.get("EURUSD")).toEqual([{ ...bar, high: 1.105, close: 1.104 }, { ...bar, time: t0 + 180_000 }]);
      expect(got.get("GBPUSD")).toEqual([{ time: t0, open: 1.3, high: 1.3, low: 1.3, close: 1.3 }]);
      expect((await store.load(t0 + 100_000)).get("EURUSD")).toEqual([{ ...bar, time: t0 + 180_000 }]);
    } finally {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("retains an update when a save fails, and prunes old candles", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archive-retry-"));
    const store = await LiveCandleArchive.open(dir);
    try {
      const spy = vi.spyOn((store as any).client, "batch").mockRejectedValueOnce(new Error("disk busy"));
      store.put("EURUSD", bar);
      await expect(store.flush()).rejects.toThrow("disk busy");
      store.put("EURUSD", { ...bar, close: 1.1005 });
      await store.flush();
      spy.mockRestore();
      expect((await store.load(0)).get("EURUSD")![0].close).toBe(1.1005);
      store.put("EURUSD", { ...bar, time: t0 + 3_600_000 });
      await store.flush();
      expect(await store.prune(t0 + 60_000)).toBe(1);
      expect((await store.load(0)).get("EURUSD")).toHaveLength(1);
    } finally {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the market records every symbol, not only gold", () => {
  const make = () => {
    const assigned = vi.fn();
    const feed = { id: "test", supports: () => true, onQuote: () => () => {}, setSymbols: assigned, stop: () => {}, status: () => ({}) } as unknown as Feed;
    return { hub: new MarketHub({ feed: "live", feeds: [feed] }), assigned };
  };
  const base = Math.floor((Date.now() - 30 * 60_000) / 60_000) * 60_000;

  it("restores recorded candles after a restart, so a chart has them before the source's history does", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archive-hub-"));
    const first = make();
    let second: ReturnType<typeof make> | undefined;
    try {
      await first.hub.startRecording(dir, { watchDelayMs: 0 });
      const watched = first.assigned.mock.calls.at(-1)![0] as string[];
      expect(watched).toContain("EURUSD");
      expect(watched).toContain("XAUUSD");
      expect(watched).toContain("US30");
      expect(watched).not.toContain("BTCUSD");
      first.hub.push({ symbol: "EURUSD", time: base, bid: 1.1, ask: 1.10002 });
      first.hub.push({ symbol: "EURUSD", time: base + 5_000, bid: 1.103, ask: 1.10302 });
      first.hub.push({ symbol: "EURUSD", time: base + 120_000, bid: 1.102, ask: 1.10202 });
      first.hub.push({ symbol: "GBPUSD", time: base, bid: 1.3, ask: 1.30002 });
      await first.hub.flushRecording();
      first.hub.stop();

      second = make();
      await second.hub.startRecording(dir, { watchDelayMs: 0 });
      expect(second.hub.quote("EURUSD")).toBeUndefined();
      expect(second.hub.recentCandles("EURUSD", "1m", 10)).toEqual([
        { time: base, open: 1.1, high: 1.103, low: 1.1, close: 1.103 },
        { time: base + 120_000, open: 1.102, high: 1.102, low: 1.102, close: 1.102 },
      ]);
      expect(second.hub.recentCandles("GBPUSD", "1m", 10)).toHaveLength(1);
      second.hub.push({ symbol: "EURUSD", time: base + 130_000, bid: 1.099, ask: 1.09902 });
      expect(second.hub.lastMinute("EURUSD")).toEqual({ time: base + 120_000, open: 1.102, high: 1.102, low: 1.099, close: 1.099 });
    } finally {
      first.hub.stop();
      second?.hub.stop();
      await first.hub.flushRecording();
      await second?.hub.flushRecording();
      await new Promise((r) => setTimeout(r, 50));
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("records only gold when MARKET_RECORD_ALL is off", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archive-off-"));
    const a = make();
    try {
      await a.hub.startRecording(dir, { all: false });
      expect(a.assigned).toHaveBeenLastCalledWith(["XAUUSD"]);
    } finally {
      a.hub.stop();
      await a.hub.flushRecording();
      await new Promise((r) => setTimeout(r, 50));
      await rm(dir, { recursive: true, force: true });
    }
  });
});
