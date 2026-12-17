import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { LiveCandleStore } from "@/server/trading/live-candles";
import { MarketHub } from "@/server/trading/market";
import type { Feed } from "@/server/trading/feeds/types";

const time = Date.UTC(2026,10,17,10);
const bar = {time,open:3800,high:3802,low:3798,close:3801};

describe("durable live gold candles", () => {
  it("upserts forming candles and restores real gaps without inventing bars", async () => {
    const dir = await mkdtemp(join(tmpdir(),"gold-store-"));
    let store = await LiveCandleStore.open(dir);
    try {
      store.put(bar);
      await store.flush();
      store.put({...bar,high:3805,close:3804});
      store.put({...bar,time:time+180000});
      store.put({...bar,time:time+240000,close:NaN});
      await store.close();
      store = await LiveCandleStore.open(dir);
      expect(await store.load()).toEqual([{...bar,high:3805,close:3804},{...bar,time:time+180000}]);
    } finally { await store.close(); await rm(dir,{recursive:true,force:true}); }
  });

  it("retains a newer update when a save fails and succeeds on retry", async () => {
    const dir = await mkdtemp(join(tmpdir(),"gold-retry-"));
    const store = await LiveCandleStore.open(dir);
    try {
      const client = (store as any).client;
      const spy = vi.spyOn(client,"batch").mockRejectedValueOnce(new Error("disk busy"));
      store.put(bar);
      await expect(store.flush()).rejects.toThrow("disk busy");
      store.put({...bar,close:3802});
      await store.flush();
      expect((await store.load())[0].close).toBe(3802);
      spy.mockRestore();
    } finally { await store.close(); await rm(dir,{recursive:true,force:true}); }
  });

  it("subscribes without viewers, stays subscribed, restores OHLC but never a tradable old quote", async () => {
    const dir = await mkdtemp(join(tmpdir(),"gold-hub-"));
    const make = () => {
      const assigned = vi.fn();
      const feed = {id:"test",supports:()=>true,onQuote:()=>()=>{},setSymbols:assigned,
        stop:()=>{},status:()=>({})} as unknown as Feed;
      return {hub:new MarketHub({feed:"live",feeds:[feed]}),assigned};
    };
    const first = make();
    let second: ReturnType<typeof make> | undefined;
    try {
      await first.hub.startRecording(dir, { all: false });
      expect(first.assigned).toHaveBeenLastCalledWith(["XAUUSD"]);
      const unwatch = first.hub.watch(["XAUUSD"]);
      unwatch();
      expect(first.assigned).toHaveBeenLastCalledWith(["XAUUSD"]);
      first.hub.push({symbol:"XAUUSD",time,bid:3800,ask:3800.25});
      first.hub.push({symbol:"XAUUSD",time:time+1000,bid:3804,ask:3804.25});
      await first.hub.flushRecording();
      first.hub.stop();
      second = make();
      await second.hub.startRecording(dir, { all: false });
      expect(second.hub.quote("XAUUSD")).toBeUndefined();
      expect(second.hub.recentCandles("XAUUSD","1m",10)).toEqual([
        {time,open:3800,high:3804,low:3800,close:3804}]);
      second.hub.push({symbol:"XAUUSD",time:time+2000,bid:3799,ask:3799.25});
      await second.hub.flushRecording();
      expect(second.hub.lastMinute("XAUUSD")).toEqual(
        {time,open:3800,high:3804,low:3799,close:3799});
    } finally {
      first.hub.stop(); second?.hub.stop();
      await first.hub.flushRecording(); await second?.hub.flushRecording();
    }
  });
});
