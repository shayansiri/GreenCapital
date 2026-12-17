import { db } from "@/server/db";
import { clusterEnabled } from "@/server/cluster/config";
import { MarketHub } from "./market";
import { TradingEngine, type EngineOptions } from "./engine";
import { TradingSettings } from "./settings";

type Platform = { hub: MarketHub; engine: TradingEngine; settings: TradingSettings; ready: Promise<void> };
const g = globalThis as unknown as { __sabzinehPlatform?: Platform };

function create(opts: EngineOptions = {}): Platform {
  const hub = new MarketHub();
  const settings = new TradingSettings();
  settings.onMarkup((symbol, pips) => hub.setAskMarkup(symbol, pips));
  const engine = new TradingEngine(hub, db, () => Date.now(), settings, opts);
  const ready = settings
    .load(db)
    .then(() => engine.start())
    .then(() => hub.startRecording())
    .catch((e) => console.error("[trading] engine failed to start", e));
  console.log(`[trading] engine started (${hub.simulated ? "simulated prices" : `live prices: ${hub.describe()}`})`);
  return { hub, engine, settings, ready };
}

export function platform(): Platform {
  if (!g.__sabzinehPlatform) {
    if (clusterEnabled()) throw new Error("[trading] the trading engine runs on the cluster's leader only");
    g.__sabzinehPlatform = create();
  }
  return g.__sabzinehPlatform;
}

export async function startLeaderPlatform(opts: EngineOptions): Promise<void> {
  if (g.__sabzinehPlatform) await stopLeaderPlatform();
  const p = create(opts);
  g.__sabzinehPlatform = p;
  await p.ready;
}

export async function stopLeaderPlatform(): Promise<void> {
  const p = g.__sabzinehPlatform;
  if (!p) return;
  delete g.__sabzinehPlatform;
  p.engine.stop();
  await Promise.race([p.engine.flush().catch(() => {}), new Promise((r) => setTimeout(r, 5_000))]);
  p.hub.stop();
  console.log("[trading] engine stopped");
}

export const currentPlatform = (): Platform | null => g.__sabzinehPlatform ?? null;
