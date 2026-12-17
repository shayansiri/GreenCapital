"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, LoaderCircle } from "lucide-react";
import { TF_MS, historyCount, mergeBar, mergeHistory, type Bar, type Timeframe, TIMEFRAMES } from "@/lib/trading/candles";
import type { Instrument } from "@/lib/trading/instruments";
import { cn } from "@/lib/cn";
import { createLiveChart, type ChartCallbacks, type ChartTrade, type DraftOrder, type LiveChart } from "./chart/engine";
import type { Candle } from "./chart/candle";
import type { DrawingApi } from "./chart/lwDrawings";
import type { IndicatorApi } from "./chart/lwIndicators";
import { DrawingToolbar, IndicatorSettings, IndicatorsDialog, SelectedDrawingBar } from "./chart-tools";
import { onThemeChange, readPalette } from "./palette";
import { TEHRAN_SHIFT_SEC } from "./format";

const toCandle = (b: Bar): Candle => ({ time: b.time / 1000 + TEHRAN_SHIFT_SEC, open: b.open, high: b.high, low: b.low, close: b.close });

export function ChartPanel({
  inst,
  timeframe,
  onTimeframe,
  onBar,
  trades,
  draft,
  ask,
  callbacks,
}: {
  inst: Instrument;
  timeframe: Timeframe;
  onTimeframe: (tf: Timeframe) => void;
  onBar: (listener: (symbol: string, bar: Bar) => void) => () => void;
  trades: ChartTrade[];
  draft: DraftOrder | null;
  ask: number | null;
  callbacks: ChartCallbacks;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<LiveChart | null>(null);
  const recentCharts = useRef(new Map<string, Bar[]>());
  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;
  const [tools, setTools] = useState<{ drawings: DrawingApi; indicators: IndicatorApi } | null>(null);
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [emptyHistory, setEmptyHistory] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!host.current) return;
    const c = createLiveChart(
      host.current,
      readPalette(),
      {
        onDraftChange: (p) => cbRef.current.onDraftChange(p),
        onLineMove: (id, f, price) => cbRef.current.onLineMove(id, f, price),
        onLineClose: (id) => cbRef.current.onLineClose(id),
        onIndicatorSettings: (id) => setSettingsId(id),
      },
      "terminal",
    );
    chart.current = c;
    setTools({ drawings: c.drawings, indicators: c.indicators });
    const off = onThemeChange(() => c.setPalette(readPalette()));
    return () => {
      off();
      c.destroy();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    const key = `${inst.id}:${timeframe}`;
    const cache = recentCharts.current;
    let bars = cache.get(key) ?? [];
    const limit = historyCount(timeframe);
    let pending = true;
    const live: Bar[] = [];
    setEmptyHistory(false);
    setLoading(bars.length < 2);
    const meta = { id: inst.id, digits: inst.digits, pip: inst.pip, timeframe, tfSec: TF_MS[timeframe] / 1000 };
    chart.current?.load(meta, bars.map(toCandle));
    const get = async (quick: boolean) => {
      const res = await fetch(`/api/terminal/candles?symbol=${inst.id}&tf=${timeframe}${quick ? "&quick=1" : ""}`, { signal: request.signal });
      const data = (await res.json()) as { bars?: Bar[]; complete?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error ?? "history unavailable");
      return { list: data.bars ?? [], complete: data.complete !== false };
    };
    const show = (list: Bar[]) => {
      if (!list.length) return;
      bars = mergeHistory(bars, list, live, limit);
      chart.current?.load(meta, bars.map(toCandle));
      if (bars.length > 1) setLoading(false);
    };
    get(true)
      .then(async ({ list, complete }) => {
        if (request.signal.aborted) return;
        show(list);
        if (complete) return;
        const full = await get(false);
        if (!request.signal.aborted && full.list.length) show(full.list);
      })
      .catch(() => undefined)
      .finally(() => {
        pending = false;
        live.length = 0;
        if (!request.signal.aborted) { setLoading(false); setEmptyHistory(bars.length < 2); }
      });
    const off = onBar((symbol, bar) => {
      if (symbol !== inst.id) return;
      const changed = mergeBar(bars, bar, timeframe, inst.group);
      if (!changed) return;
      if (pending) mergeBar(live, bar, timeframe, inst.group);
      chart.current?.update(toCandle(changed));
      if (bars.length === 2) { setLoading(false); setEmptyHistory(false); }
    });
    return () => {
      request.abort();
      off();
      if (bars.length) {
        cache.delete(key);
        cache.set(key, bars.slice(-limit));
        if (cache.size > 8) cache.delete(cache.keys().next().value!);
      }
    };
  }, [inst, timeframe, onBar]);

  useEffect(() => chart.current?.setTrades(trades), [trades]);
  useEffect(() => chart.current?.setDraft(draft), [draft]);
  useEffect(() => chart.current?.setAsk(ask), [ask]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 overflow-x-auto border-b border-line px-2 py-1.5 [scrollbar-width:none]" dir="ltr">
        {TIMEFRAMES.map((tf) => (
          <button
            key={tf}
            type="button"
            onClick={() => onTimeframe(tf)}
            aria-pressed={tf === timeframe}
            className={cn(
              "h-7 shrink-0 rounded-md px-2 font-mono text-xs font-semibold transition",
              tf === timeframe ? "bg-brand text-brand-ink" : "text-ink-2 hover:bg-surface-2",
            )}
          >
            {tf}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-line" />
        <button
          type="button"
          onClick={() => setIndicatorsOpen(true)}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-ink-2 hover:bg-surface-2"
          dir="rtl"
        >
          <Activity className="size-4" aria-hidden />
          اندیکاتورها
        </button>
        {loading ? <LoaderCircle className="ms-auto size-4 animate-spin text-muted" aria-label="در حال بارگذاری" /> : null}
      </div>
      <div className="flex min-h-0 flex-1" dir="ltr">
        {tools ? <DrawingToolbar api={tools.drawings} /> : null}
        <div className="relative min-h-0 min-w-0 flex-1">
          <div ref={host} className="absolute inset-0" />
          {loading || emptyHistory ? (
            <span role="status" dir="rtl" className="pointer-events-none absolute inset-x-0 top-12 z-10 text-center text-xs text-muted">
              {loading ? "در حال دریافت کندل‌ها…" : "تاریخچه کافی برای این نماد در دسترس نیست"}
            </span>
          ) : null}
          {tools ? <SelectedDrawingBar api={tools.drawings} /> : null}
        </div>
      </div>
      {tools ? <IndicatorsDialog api={tools.indicators} open={indicatorsOpen} onClose={() => setIndicatorsOpen(false)} /> : null}
      {tools && settingsId ? <IndicatorSettings key={settingsId} api={tools.indicators} id={settingsId} onClose={() => setSettingsId(null)} /> : null}
    </div>
  );
}
