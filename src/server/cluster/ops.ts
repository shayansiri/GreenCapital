import "server-only";
import { db } from "@/server/db";
import { platform } from "@/server/trading";
import type { SettingsChange } from "@/server/trading/settings";
import { leaderFeeds, type FeedInterest } from "./feed";

export const LEADER_OPS = {
  async terminalInit(args: { accountId: string }) {
    const { engine, hub, settings, ready } = platform();
    await ready;
    return { initial: await engine.snapshot(args.accountId), commissions: settings.commissions(), simulated: hub.simulated };
  },
  async tradingRows(_args: Record<string, never>) {
    const { hub, settings, ready } = platform();
    await ready;
    return settings.list().map((s) => {
      const q = hub.quote(s.symbol);
      return { ...s, bid: q?.bid ?? null, ask: q?.ask ?? null };
    });
  },
  async streamdataDetails(_args: Record<string, never>) {
    const { hub, ready } = platform();
    await ready;
    return { simulated: hub.simulated, details: hub.streamdata()?.details() ?? null };
  },
  async saveTradingSettings(args: { adminId: string; changes: SettingsChange[] }) {
    const { settings, ready } = platform();
    await ready;
    await settings.save(db, args.adminId, args.changes);
    return true;
  },
  async closeAllAsAdmin(args: { accountIds: string[]; note: string }) {
    const { engine, ready } = platform();
    await ready;
    let open = 0;
    for (const id of args.accountIds) open += await engine.closeAllAsAdmin(id, args.note);
    return open;
  },
  async liveSync(args: FeedInterest) {
    return leaderFeeds().sync(args);
  },
  async release(args: { accountIds: string[] }) {
    const { engine, ready } = platform();
    await ready;
    await engine.release(args.accountIds);
    return true;
  },
};

export type LeaderOps = typeof LEADER_OPS;
export type LeaderOp = keyof LeaderOps;
