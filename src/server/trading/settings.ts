import { INSTRUMENTS, INSTRUMENT_MAP, unitOf, type Instrument } from "@/lib/trading/instruments";
import { DomainError } from "@/lib/errors";
import { faNum } from "@/lib/format";
import { round2 } from "@/lib/trading/math";
import { instrumentSettings } from "@/server/db/schema";
import type { Executor } from "@/server/db";
import { logActivity } from "@/server/services/activity";
import type { Pricing } from "./engine";

export const MAX_COMMISSION_PER_LOT = 1000;

export const maxAskMarkup = (inst: Instrument) => Math.round((inst.sim.price * 0.05) / inst.pip);

export const markupStep = (inst: Instrument) => Number((10 ** -inst.digits / inst.pip).toPrecision(6));

type Saved = { commissionPerLot: number | null; askMarkupPips: number };

export type SymbolSettings = {
  symbol: string;
  name: string;
  group: Instrument["group"];
  digits: number;
  pip: number;
  unit: "pip" | "point";
  defaultCommission: number;
  commissionPerLot: number | null;
  askMarkupPips: number;
  maxAskMarkup: number;
  markupStep: number;
};

export type SettingsChange = { symbol: string; commissionPerLot: number | null; askMarkupPips: number };


export class TradingSettings implements Pricing {
  private saved = new Map<string, Saved>();
  private markupListeners = new Set<(symbol: string, pips: number) => void>();
  private changeListeners = new Set<() => void>();

  async load(ex: Executor) {
    for (const row of await ex.select().from(instrumentSettings)) {
      if (!INSTRUMENT_MAP[row.symbol]) continue;
      this.saved.set(row.symbol, { commissionPerLot: row.commissionPerLot, askMarkupPips: row.askMarkupPips });
      this.emitMarkup(row.symbol);
    }
  }

  commissionPerLot(symbol: string): number {
    return this.saved.get(symbol)?.commissionPerLot ?? INSTRUMENT_MAP[symbol]?.commissionPerLot ?? 0;
  }

  commissions(): Record<string, number> {
    return Object.fromEntries(INSTRUMENTS.map((i) => [i.id, this.commissionPerLot(i.id)]));
  }

  onChange(fn: () => void): () => void {
    this.changeListeners.add(fn);
    return () => this.changeListeners.delete(fn);
  }

  askMarkupPips(symbol: string): number {
    return this.saved.get(symbol)?.askMarkupPips ?? 0;
  }

  onMarkup(fn: (symbol: string, pips: number) => void): () => void {
    this.markupListeners.add(fn);
    for (const [symbol, s] of this.saved) if (s.askMarkupPips) fn(symbol, s.askMarkupPips);
    return () => this.markupListeners.delete(fn);
  }

  private emitMarkup(symbol: string) {
    for (const fn of this.markupListeners) fn(symbol, this.askMarkupPips(symbol));
  }

  list(): SymbolSettings[] {
    return INSTRUMENTS.map((inst) => ({
      symbol: inst.id,
      name: inst.name,
      group: inst.group,
      digits: inst.digits,
      pip: inst.pip,
      unit: unitOf(inst),
      defaultCommission: inst.commissionPerLot,
      commissionPerLot: this.saved.get(inst.id)?.commissionPerLot ?? null,
      askMarkupPips: this.askMarkupPips(inst.id),
      maxAskMarkup: maxAskMarkup(inst),
      markupStep: markupStep(inst),
    }));
  }

  async save(ex: Executor, adminId: string, changes: SettingsChange[]): Promise<string[]> {
    const changed: { change: SettingsChange; before: Saved }[] = [];
    for (const c of changes) {
      const inst = INSTRUMENT_MAP[c.symbol];
      if (!inst) throw new DomainError(`نماد ${c.symbol} معتبر نیست.`);
      if (c.commissionPerLot !== null && !(c.commissionPerLot >= 0 && c.commissionPerLot <= MAX_COMMISSION_PER_LOT)) {
        throw new DomainError(`کمیسیون ${c.symbol} باید بین ۰ و ${faNum(MAX_COMMISSION_PER_LOT)} دلار باشد.`);
      }
      if (!(Math.abs(c.askMarkupPips) <= maxAskMarkup(inst))) {
        const max = faNum(maxAskMarkup(inst));
        throw new DomainError(`تغییر Ask برای ${c.symbol} باید بین منفی ${max} و ${max} ${unitOf(inst) === "pip" ? "پیپ" : "پوینت"} باشد.`);
      }
      const rate = c.commissionPerLot === null ? null : round2(c.commissionPerLot);
      const commissionPerLot = rate === inst.commissionPerLot ? null : rate;
      const step = markupStep(inst);
      const askMarkupPips = Number((Math.round(c.askMarkupPips / step) * step).toPrecision(10));
      const before = this.saved.get(c.symbol) ?? { commissionPerLot: null, askMarkupPips: 0 };
      if (before.commissionPerLot === commissionPerLot && before.askMarkupPips === askMarkupPips) continue;
      changed.push({ change: { symbol: c.symbol, commissionPerLot, askMarkupPips }, before });
    }
    if (changed.length === 0) return [];

    await ex.transaction(async (tx) => {
      for (const { change } of changed) {
        const values = { commissionPerLot: change.commissionPerLot, askMarkupPips: change.askMarkupPips, updatedBy: adminId, updatedAt: new Date() };
        await tx
          .insert(instrumentSettings)
          .values({ symbol: change.symbol, ...values })
          .onConflictDoUpdate({ target: instrumentSettings.symbol, set: values });
      }
      await logActivity(tx, {
        actorId: adminId,
        action: "trading_settings_updated",
        entityType: "trading_settings",
        entityId: changed.map((c) => c.change.symbol).join(","),
        summary: `تنظیمات معاملات: ${changed.map(({ change, before }) => describe(change, before)).join("؛ ")}`,
      });
    });

    for (const { change } of changed) {
      const markupChanged = (this.saved.get(change.symbol)?.askMarkupPips ?? 0) !== change.askMarkupPips;
      this.saved.set(change.symbol, { commissionPerLot: change.commissionPerLot, askMarkupPips: change.askMarkupPips });
      if (markupChanged) this.emitMarkup(change.symbol);
    }
    for (const fn of this.changeListeners) fn();
    return changed.map((c) => c.change.symbol);
  }
}

function describe(change: SettingsChange, before: Saved): string {
  const inst = INSTRUMENT_MAP[change.symbol];
  const unit = unitOf(inst) === "pip" ? "پیپ" : "پوینت";
  const parts: string[] = [];
  const rate = (v: number | null) => `${v ?? inst.commissionPerLot}$${v === null ? " (پیش‌فرض)" : ""}`;
  if (before.commissionPerLot !== change.commissionPerLot) parts.push(`کمیسیون ${rate(before.commissionPerLot)} ← ${rate(change.commissionPerLot)}`);
  if (before.askMarkupPips !== change.askMarkupPips) parts.push(`تغییر Ask ${before.askMarkupPips} ← ${change.askMarkupPips} ${unit}`);
  return `${change.symbol} ${parts.join("، ")}`;
}
