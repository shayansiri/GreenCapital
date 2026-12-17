import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LogicalRange,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle } from "./candle";
import { createNavButtons, lwNavActions } from "./navButtons";
import { readLwLayout, writeLwLayout } from "./drawings";
import { createDrawingLayer } from "./lwDrawings";
import { createIndicatorLayer } from "./lwIndicators";

export type ChartPalette = {
  axis: string;
  grid: string;
  text: string;
  surface: string;
  accent: string;
  gain: string;
  loss: string;
  line: string;
  candleUp: string;
  candleDown: string;
};

export type ChartTrade = {
  id: string;
  kind: "position" | "order";
  side: "buy" | "sell";
  label: string;
  volume: number;
  entry: number;
  sl: number | null;
  tp: number | null;
  profitUsd: number | null;
  usdPerUnit: number | null;
  trailing?: boolean;
  tpLevels?: { price: number; volume: number }[];
};

export type DraftOrder = {
  side: "buy" | "sell";
  entry: number;
  sl: number;
  tp: number;
  title: string;
  lots: number;
  riskUsd: number;
  rewardUsd: number;
  rr: number;
};

export type ChartCallbacks = {
  onDraftChange: (patch: Partial<Pick<DraftOrder, "entry" | "sl" | "tp">>) => void;
  onLineMove: (tradeId: string, field: "entry" | "sl" | "tp", price: number) => void;
  onLineClose: (tradeId: string) => void;
  onIndicatorSettings?: (id: string) => void;
};

export type ChartSymbol = { id: string; digits: number; pip: number; timeframe: string; tfSec: number };

type DragTarget =
  | { kind: "draft"; field: "entry" | "sl" | "tp" | "all"; startY: number; start: { entry: number; sl: number; tp: number } }
  | { kind: "line"; tradeId: string; field: "entry" | "sl" | "tp" };

const FUTURE = 60;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration> = {}): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e.style, style);
  return e;
}

const money = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;

export type LiveChart = ReturnType<typeof createLiveChart>;

export function createLiveChart(container: HTMLElement, initialPalette: ChartPalette, cb: ChartCallbacks, layoutKey: string) {
  let pal = initialPalette;
  let sym: ChartSymbol | null = null;
  let candles: Candle[] = [];
  let future: number[] = [];
  let trades: ChartTrade[] = [];
  let draft: DraftOrder | null = null;
  let ask: number | null = null;
  let priceLines: IPriceLine[] = [];
  let draftLines: IPriceLine[] = [];
  let askLine: IPriceLine | null = null;
  let drag: DragTarget | null = null;
  let dragPrices: { entry: number; sl: number; tp: number } | null = null;
  let lineDrag: { tradeId: string; field: "entry" | "sl" | "tp"; price: number } | null = null;
  let grabDy = 0;
  let dragFromY = 0;
  let dragToY = 0;
  let destroyed = false;

  if (getComputedStyle(container).position === "static") container.style.position = "relative";
  const chartEl = el("div", { position: "absolute", inset: "0", zIndex: "0" });
  const overlay = el("div", { position: "absolute", inset: "0", pointerEvents: "none", overflow: "hidden", direction: "ltr" });
  const legend = el("div", { position: "absolute", left: "10px", top: "8px", fontSize: "12px", pointerEvents: "none", direction: "ltr", whiteSpace: "nowrap", zIndex: "3" });
  const ohlc = el("div");
  legend.append(ohlc);
  container.append(chartEl, overlay, legend);

  const chart: IChartApi = createChart(chartEl, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: "transparent" }, fontFamily: "var(--font-geist-mono), ui-monospace, monospace", fontSize: 11, attributionLogo: false },
    crosshair: { mode: CrosshairMode.Normal },
    timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 0, shiftVisibleRangeOnNewBar: false, minBarSpacing: 0.05 },
    rightPriceScale: { scaleMargins: { top: 0.12, bottom: 0.12 } },
    localization: { locale: "en-US" },
  });
  const series: ISeriesApi<"Candlestick"> = chart.addSeries(CandlestickSeries, {
    borderVisible: false,
    autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
      const res = original();
      if (!res?.priceRange) return res;
      const levels: number[] = [];
      if (draft) levels.push(draft.entry, draft.sl, draft.tp);
      for (const t of trades) for (const v of [t.entry, t.sl, t.tp, ...(t.tpLevels ?? []).map((l) => l.price)]) if (v) levels.push(v);
      if (!levels.length) return res;
      return {
        ...res,
        priceRange: {
          minValue: Math.min(res.priceRange.minValue, ...levels),
          maxValue: Math.max(res.priceRange.maxValue, ...levels),
        },
      };
    },
  });
  const spacer: ISeriesApi<"Line"> = chart.addSeries(LineSeries, { lineVisible: false, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });

  const digits = () => sym?.digits ?? 2;
  const fmt = (p: number) => p.toFixed(digits());
  const roundPrice = (p: number) => Number(p.toFixed(digits()));
  const tfSec = () => sym?.tfSec ?? 60;

  const layout = readLwLayout(layoutKey);
  const colors = () => ({ text: pal.text, surface: pal.surface, grid: pal.grid, gain: pal.gain, loss: pal.loss });
  const drawings = createDrawingLayer(
    {
      container,
      before: overlay,
      chart,
      series,
      times: () => (future.length ? candles.map((c) => c.time).concat(future) : candles.map((c) => c.time)),
      candles: () => candles,
      stepSec: () => tfSec(),
      digits: () => digits(),
      pip: () => sym?.pip ?? 1,
      roundPrice,
      colors,
      paneHeight: () => plotBox().h,
      plotWidth: () => chart.timeScale().width(),
      onChange: (all) => {
        layout.drawings = all;
        writeLwLayout(layoutKey, layout);
      },
    },
    "",
    layout.drawings,
  );
  const indicators = createIndicatorLayer(
    {
      chart,
      container,
      legend,
      digits: () => digits(),
      colors,
      onChange: (list) => {
        layout.indicators = list;
        writeLwLayout(layoutKey, layout);
      },
      onSettings: (id) => cb.onIndicatorSettings?.(id),
    },
    layout.indicators,
  );
  const nav = createNavButtons({
    container,
    paneBox: () => plotBox(),
    colors: () => ({ surface: pal.surface, text: pal.text, border: pal.grid }),
    actions: lwNavActions(
      chart,
      () => candles.length,
      () => future.length,
      () => defaultView(),
    ),
  });

  function applyTheme() {
    chart.applyOptions({
      layout: { textColor: pal.axis },
      grid: { vertLines: { color: pal.grid + "80" }, horzLines: { color: pal.grid + "80" } },
      rightPriceScale: { borderColor: pal.grid },
      timeScale: { borderColor: pal.grid },
      crosshair: { vertLine: { labelBackgroundColor: pal.accent }, horzLine: { labelBackgroundColor: pal.accent } },
    });
    series.applyOptions({ upColor: pal.candleUp, downColor: pal.candleDown, wickUpColor: pal.candleUp, wickDownColor: pal.candleDown });
    legend.style.color = pal.text;
    nav.applyTheme();
    drawTrades();
    render();
  }

  function setFuture(lastSec: number) {
    const f: { time: UTCTimestamp }[] = [];
    for (let i = 1; i <= FUTURE; i++) f.push({ time: (lastSec + i * tfSec()) as UTCTimestamp });
    future = f.map((x) => x.time);
    spacer.setData(f);
  }

  function defaultView() {
    const n = candles.length;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 120), to: n + 20 });
    chart.priceScale("right").applyOptions({ autoScale: true });
  }

  function load(next: ChartSymbol, data: Candle[]) {
    const symbolChanged = sym?.id !== next.id;
    sym = next;
    if (symbolChanged) drawings.setSymbol(next.id);
    candles = data.map((c) => ({ ...c }));
    series.applyOptions({ priceFormat: { type: "price", precision: digits(), minMove: 1 / 10 ** digits() } });
    chart.applyOptions({ timeScale: { secondsVisible: false } });
    series.setData(candles.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
    setFuture(candles[candles.length - 1]?.time ?? Math.floor(Date.now() / 1000));
    indicators.setBars(candles);
    defaultView();
    setLegend(candles[candles.length - 1]);
    drawTrades();
    render();
  }

  let indicatorTimer: ReturnType<typeof setTimeout> | null = null;
  function update(c: Candle) {
    if (!sym) return;
    const last = candles[candles.length - 1];
    if (last && c.time < last.time) return;
    const ts = chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    const following = range ? range.to >= candles.length - 2 : true;
    let added = false;
    if (last && c.time === last.time) candles[candles.length - 1] = { ...c };
    else {
      candles.push({ ...c });
      added = true;
    }
    series.update({ ...c, time: c.time as UTCTimestamp });
    if (added) {
      setFuture(c.time);
      if (range && following) ts.setVisibleLogicalRange({ from: range.from + 1, to: range.to + 1 } as LogicalRange);
    }
    if (!indicatorTimer) {
      indicatorTimer = setTimeout(() => {
        indicatorTimer = null;
        if (!destroyed) indicators.setBars(candles);
      }, 1000);
    }
    setLegend(c);
    render();
  }

  function setLegend(c: Candle | undefined) {
    if (!c || !sym) {
      ohlc.textContent = "";
      return;
    }
    const up = c.close >= c.open;
    const col = up ? pal.candleUp : pal.candleDown;
    const chg = ((c.close - c.open) / c.open) * 100;
    ohlc.innerHTML =
      `<b style="font-weight:700">${sym.id}</b> <span style="opacity:.6">· ${sym.timeframe} · Green Capital</span>&nbsp;&nbsp;` +
      ["O", "H", "L", "C"].map((k, i) => `<span style="opacity:.6">${k}</span><span style="color:${col}">${fmt([c.open, c.high, c.low, c.close][i])}</span>`).join(" ") +
      ` <span style="color:${col}">${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%</span>`;
  }
  chart.subscribeCrosshairMove((p) => {
    const d = p.time !== undefined ? (p.seriesData.get(series) as Candle | undefined) : undefined;
    setLegend(d && "open" in d ? d : candles[candles.length - 1]);
    indicators.crosshair(p.time !== undefined ? p : null);
  });

  function lineAt(t: ChartTrade, field: "entry" | "sl" | "tp") {
    const dragged = lineDrag?.tradeId === t.id && lineDrag.field === field && !(t.kind === "position" && field === "entry");
    return dragged ? lineDrag!.price : t[field];
  }

  function pulledOut(t: ChartTrade): { price: number; target: boolean } | null {
    if (t.kind !== "position" || lineDrag?.tradeId !== t.id || lineDrag.field !== "entry") return null;
    const bid = candles[candles.length - 1]?.close ?? t.entry;
    const from = t.side === "buy" ? bid : (ask ?? bid);
    return { price: lineDrag.price, target: (t.side === "buy" ? 1 : -1) * (lineDrag.price - from) > 0 };
  }

  function drawTrades() {
    for (const l of priceLines) series.removePriceLine(l);
    priceLines = [];
    for (const t of trades) {
      const cur = (field: "entry" | "sl" | "tp") => lineAt(t, field);
      const pending = t.kind === "order";
      const out = pulledOut(t);
      if (out) {
        priceLines.push(
          series.createPriceLine({ price: out.price, color: out.target ? pal.gain : pal.loss, lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: out.target ? "TP" : "SL" }),
        );
      }
      priceLines.push(
        series.createPriceLine({
          price: cur("entry")!,
          color: pending ? pal.accent : pal.line,
          lineWidth: 1,
          lineStyle: pending ? LineStyle.Dashed : LineStyle.Solid,
          axisLabelVisible: true,
          title: "",
        }),
      );
      const sl = cur("sl");
      const tp = cur("tp");
      if (sl) priceLines.push(series.createPriceLine({ price: sl, color: pal.loss, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" }));
      if (tp) priceLines.push(series.createPriceLine({ price: tp, color: pal.gain, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" }));
      for (const l of t.tpLevels ?? []) {
        priceLines.push(series.createPriceLine({ price: l.price, color: pal.gain, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "" }));
      }
    }
    if (askLine) series.removePriceLine(askLine);
    askLine = ask ? series.createPriceLine({ price: ask, color: pal.loss + "aa", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "Ask" }) : null;
  }

  function plotBox() {
    const ts = chart.timeScale();
    return { w: ts.width(), h: chart.panes()[0]?.getHeight() ?? container.clientHeight - ts.height() };
  }
  const y = (price: number) => series.priceToCoordinate(price);

  function lastBarX(): number | null {
    const last = candles[candles.length - 1];
    return last ? chart.timeScale().timeToCoordinate(last.time as UTCTimestamp) : null;
  }

  function priceAtY(py: number): number | null {
    const p = series.coordinateToPrice(py);
    return p === null ? null : roundPrice(p as number);
  }

  const coarse = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  function draggable<T extends HTMLElement>(h: T): T {
    h.style.touchAction = "none";
    h.style.userSelect = "none";
    h.style.setProperty("-webkit-user-select", "none");
    h.style.setProperty("-webkit-touch-callout", "none");
    return h;
  }

  function startDrag(e: PointerEvent, target: DragTarget) {
    if (e.button !== 0 || drag) return;
    e.preventDefault();
    e.stopPropagation();
    drag = target;
    if (target.kind === "draft") dragPrices = { ...target.start };
    const at = (() => {
      if (target.kind === "draft") return target.field === "all" ? null : target.start[target.field];
      const t = trades.find((x) => x.id === target.tradeId);
      return t?.[target.field] ?? null;
    })();
    const lineY = at ? y(at) : null;
    grabDy = lineY === null ? 0 : e.clientY - container.getBoundingClientRect().top - lineY;
    dragFromY = dragToY = e.clientY;
    const id = e.pointerId;
    try {
      container.setPointerCapture(id);
    } catch {
    }
    chart.applyOptions({ handleScroll: false, handleScale: false });
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      ev.preventDefault();
      onDrag(ev);
    };
    const holdPage = (ev: TouchEvent) => {
      if (ev.cancelable) ev.preventDefault();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("touchmove", holdPage);
      try {
        if (container.hasPointerCapture(id)) container.releasePointerCapture(id);
      } catch {
      }
      if (!destroyed) chart.applyOptions({ handleScroll: true, handleScale: true });
      if (ev.type === "pointerup") onDrag(ev);
      finishDrag();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("touchmove", holdPage, { passive: false });
  }

  function onDrag(e: PointerEvent) {
    if (!drag) return;
    dragToY = e.clientY;
    const rect = container.getBoundingClientRect();
    const price = priceAtY(e.clientY - rect.top - grabDy);
    if (price === null) return;
    if (drag.kind === "draft") {
      const s = drag.start;
      if (drag.field === "all") {
        const startPrice = priceAtY(drag.startY - grabDy);
        if (startPrice === null) return;
        const d = price - startPrice;
        dragPrices = { entry: roundPrice(s.entry + d), sl: roundPrice(s.sl + d), tp: roundPrice(s.tp + d) };
      } else {
        const cur = dragPrices ?? s;
        const dir = draft?.side === "sell" ? -1 : 1;
        const tick = 10 ** -digits();
        let p = price;
        if (drag.field === "sl" && dir * (cur.entry - p) <= 0) p = cur.entry - dir * tick;
        if (drag.field === "tp" && dir * (p - cur.entry) <= 0) p = cur.entry + dir * tick;
        if (drag.field === "entry") {
          if (dir * (p - cur.sl) <= 0) p = cur.sl + dir * tick;
          if (dir * (cur.tp - p) <= 0) p = cur.tp - dir * tick;
        }
        dragPrices = { ...cur, [drag.field]: roundPrice(p) };
      }
      cb.onDraftChange(dragPrices);
    } else {
      lineDrag = { tradeId: drag.tradeId, field: drag.field, price };
      drawTrades();
    }
    render();
  }

  function finishDrag() {
    const own = drag?.kind === "line" && drag.field === "entry" && trades.find((t) => t.id === lineDrag?.tradeId)?.kind === "position";
    const moved = Math.abs(dragToY - dragFromY) >= 6;
    if (drag?.kind === "line" && lineDrag && (!own || moved)) cb.onLineMove(lineDrag.tradeId, lineDrag.field, lineDrag.price);
    if (drag?.kind === "draft" && dragPrices) cb.onDraftChange(dragPrices);
    drag = null;
    dragPrices = null;
    lineDrag = null;
    drawTrades();
    render();
  }

  function chip(text: string, bg: string, fg = "#fff") {
    const c = el("div", {
      position: "absolute",
      padding: "1px 6px",
      borderRadius: "4px",
      background: bg,
      color: fg,
      fontSize: "11px",
      fontWeight: "600",
      whiteSpace: "nowrap",
      lineHeight: "18px",
      fontVariantNumeric: "tabular-nums",
    });
    c.textContent = text;
    return c;
  }

  function handleBar(top: number, left: number, width: number, color: string, onDown: (e: PointerEvent) => void, title: string) {
    const touch = coarse();
    const hh = touch ? 36 : 14;
    const dot = touch ? 16 : 12;
    const h = draggable(el("div", { position: "absolute", left: `${left}px`, top: `${top - hh / 2}px`, width: `${width}px`, height: `${hh}px`, cursor: "ns-resize", pointerEvents: "auto" }));
    h.title = title;
    h.append(el("div", { position: "absolute", left: "0", right: "0", top: `${hh / 2 - 1}px`, height: "2px", background: color }));
    for (const side of ["left", "right"] as const) {
      h.append(
        el("div", {
          position: "absolute",
          [side]: `${-dot / 2}px`,
          top: `${(hh - dot) / 2}px`,
          width: `${dot}px`,
          height: `${dot}px`,
          borderRadius: "50%",
          background: "#fff",
          border: `2px solid ${color}`,
          boxSizing: "border-box",
          boxShadow: "0 1px 3px rgba(0,0,0,.35)",
        }),
      );
    }
    h.addEventListener("pointerdown", onDown);
    return h;
  }

  function renderDraft(frag: DocumentFragment) {
    const d = draft;
    if (!d) return;
    const prices = dragPrices ?? { entry: d.entry, sl: d.sl, tp: d.tp };
    const ye = y(prices.entry);
    const ys = y(prices.sl);
    const yt = y(prices.tp);
    if (ye === null || ys === null || yt === null) return;
    const { w } = plotBox();
    const lx = lastBarX();
    const x0 = Math.max(0, Math.min(w - 160, (lx ?? w * 0.7) + 6));
    const width = Math.max(150, Math.min(300, w - x0 - 8));
    const pip = sym?.pip ?? 1;
    const box = (top: number, bottom: number, rgba: string) =>
      draggable(el("div", { position: "absolute", left: `${x0}px`, width: `${width}px`, top: `${Math.min(top, bottom)}px`, height: `${Math.abs(bottom - top)}px`, background: rgba, pointerEvents: "auto", cursor: "move" }));
    const profit = box(ye, yt, "rgba(38,194,129,0.18)");
    const loss = box(ye, ys, "rgba(242,84,102,0.18)");
    const start = { entry: d.entry, sl: d.sl, tp: d.tp };
    for (const b of [profit, loss]) b.addEventListener("pointerdown", (e) => startDrag(e, { kind: "draft", field: "all", startY: e.clientY - container.getBoundingClientRect().top, start }));
    frag.append(profit, loss);

    const dir = d.side === "buy" ? 1 : -1;
    const tpDist = (prices.tp - prices.entry) * dir;
    const slDist = (prices.entry - prices.sl) * dir;
    const tpLabel = chip(`Target: ${(tpDist / pip).toFixed(1)} pips  ${money(d.rewardUsd)}`, pal.gain);
    tpLabel.style.left = `${x0 + width / 2}px`;
    tpLabel.style.transform = "translateX(-50%)";
    tpLabel.style.top = `${(dir > 0 ? Math.min(yt, ye) : Math.max(yt, ye)) + (dir > 0 ? -22 : 4)}px`;
    const slLabel = chip(`Stop: ${(slDist / pip).toFixed(1)} pips  ${money(-d.riskUsd)}`, pal.loss);
    slLabel.style.left = `${x0 + width / 2}px`;
    slLabel.style.transform = "translateX(-50%)";
    slLabel.style.top = `${(dir > 0 ? Math.max(ys, ye) : Math.min(ys, ye)) + (dir > 0 ? 4 : -22)}px`;
    const mid = chip(`${d.title} · ${d.lots} lots · R:R ${d.rr.toFixed(2)}`, pal.surface, pal.text);
    mid.style.border = `1px solid ${pal.grid}`;
    mid.style.left = `${x0 + width / 2}px`;
    mid.style.transform = "translate(-50%, -50%)";
    mid.style.top = `${ye}px`;
    mid.style.pointerEvents = "none";
    frag.append(
      handleBar(yt, x0, width, pal.gain, (e) => startDrag(e, { kind: "draft", field: "tp", startY: 0, start }), "حد سود (TP): برای جابه‌جایی بکشید"),
      handleBar(ys, x0, width, pal.loss, (e) => startDrag(e, { kind: "draft", field: "sl", startY: 0, start }), "حد ضرر (SL): برای جابه‌جایی بکشید"),
      handleBar(ye, x0, width, pal.line, (e) => startDrag(e, { kind: "draft", field: "entry", startY: 0, start }), "قیمت ورود: برای سفارش لیمیت یا استاپ بکشید"),
      tpLabel,
      slLabel,
      mid,
    );
  }

  function renderTradeChips(frag: DocumentFragment) {
    const right = chart.priceScale("right").width() + 8;
    const pads: HTMLElement[] = [];
    const touch = coarse();
    const pad = (py: number, onDown: (e: PointerEvent) => void) => {
      if (!touch) return;
      const p = draggable(el("div", { position: "absolute", right: `${right - 6}px`, width: "168px", top: `${py - 22}px`, height: "44px", pointerEvents: "auto" }));
      p.addEventListener("pointerdown", onDown);
      pads.push(p);
    };
    for (const t of trades) {
      const cur = (field: "entry" | "sl" | "tp") => lineAt(t, field);
      const ye = y(cur("entry")!);
      if (ye !== null) {
        const box = el("div", {
          position: "absolute",
          top: `${ye - 10}px`,
          right: `${right}px`,
          display: "flex",
          alignItems: "stretch",
          pointerEvents: "auto",
          borderRadius: "4px",
          overflow: "hidden",
          border: `1px solid ${t.kind === "order" ? pal.accent : pal.line}`,
          fontSize: "11px",
          fontWeight: "600",
          background: pal.surface,
          color: pal.text,
          fontVariantNumeric: "tabular-nums",
        });
        const sideTag = el("span", { padding: "1px 6px", background: t.side === "buy" ? pal.gain : pal.loss, color: "#fff" });
        sideTag.textContent = t.label;
        const qty = el("span", { padding: "1px 6px", borderInlineEnd: `1px solid ${pal.grid}` });
        qty.textContent = `${t.volume}`;
        box.append(sideTag, qty);
        if (t.kind === "position") {
          const pl = el("span", { padding: "1px 6px", color: (t.profitUsd ?? 0) >= 0 ? pal.gain : pal.loss });
          pl.textContent = t.profitUsd === null ? "…" : money(t.profitUsd);
          box.append(pl);
          box.style.cursor = "ns-resize";
          box.title = "برای حد سود این خط را به سمت سود و برای حد ضرر به سمت ضرر بکشید و رها کنید";
          draggable(box);
          box.addEventListener("pointerdown", (e) => {
            if ((e.target as HTMLElement).dataset.close) return;
            startDrag(e, { kind: "line", tradeId: t.id, field: "entry" });
          });
          pad(ye, (e) => startDrag(e, { kind: "line", tradeId: t.id, field: "entry" }));
        } else {
          box.style.cursor = "ns-resize";
          box.title = "برای جابه‌جایی قیمت سفارش بکشید";
          draggable(box);
          box.addEventListener("pointerdown", (e) => {
            if ((e.target as HTMLElement).dataset.close) return;
            startDrag(e, { kind: "line", tradeId: t.id, field: "entry" });
          });
          pad(ye, (e) => startDrag(e, { kind: "line", tradeId: t.id, field: "entry" }));
        }
        const x = el("button", { padding: "0 6px", background: "transparent", color: pal.text, border: "none", borderInlineStart: `1px solid ${pal.grid}`, cursor: "pointer", font: "inherit" });
        x.textContent = "✕";
        x.dataset.close = "1";
        x.title = t.kind === "position" ? "بستن پوزیشن" : "لغو سفارش";
        x.setAttribute("aria-label", x.title);
        x.addEventListener("pointerdown", (e) => e.stopPropagation());
        x.addEventListener("click", (e) => {
          e.stopPropagation();
          cb.onLineClose(t.id);
        });
        box.append(x);
        frag.append(box);
      }
      const out = pulledOut(t);
      const yo = out ? y(out.price) : null;
      if (out && yo !== null) {
        const usd = t.usdPerUnit === null ? null : (out.price - t.entry) * (t.side === "buy" ? 1 : -1) * t.usdPerUnit;
        const c = chip(`${out.target ? "TP" : "SL"}${usd === null ? "" : `  ${money(usd)}`}`, out.target ? pal.gain : pal.loss);
        c.style.right = `${right}px`;
        c.style.top = `${yo - 10}px`;
        c.style.pointerEvents = "none";
        c.style.boxShadow = "0 2px 8px rgba(0,0,0,.3)";
        frag.append(c);
      }
      const steps = t.tpLevels ?? [];
      const perLot = t.usdPerUnit === null || !t.volume ? null : t.usdPerUnit / t.volume;
      const dir = t.side === "buy" ? 1 : -1;
      steps.forEach((l, i) => {
        const py = y(l.price);
        if (py === null) return;
        const usd = perLot === null ? null : (l.price - t.entry) * dir * perLot * Math.min(l.volume, t.volume);
        const c = chip(`TP${i + 1} ${l.volume}${usd === null ? "" : `  ${money(usd)}`}`, pal.gain);
        c.style.right = `${right}px`;
        c.style.top = `${py - 10}px`;
        c.style.pointerEvents = "auto";
        c.style.opacity = "0.85";
        c.title = `حد سود مرحله ${(i + 1).toLocaleString("fa-IR")}: ${l.volume} لات این‌جا بسته می‌شود. برای تغییر، پوزیشن را ویرایش کنید.`;
        frag.append(c);
      });
      const restLots = Math.max(0, t.volume - steps.reduce((sum, l) => sum + l.volume, 0));
      for (const field of ["sl", "tp"] as const) {
        const p = cur(field);
        if (!p) continue;
        const py = y(p);
        if (py === null) continue;
        const lotsHere = field === "tp" && steps.length ? restLots : t.volume;
        const usd = perLot === null ? null : (p - t.entry) * dir * perLot * lotsHere;
        const tag = field === "sl" && t.trailing ? "TS" : field === "tp" && steps.length ? `TP${steps.length + 1}` : field.toUpperCase();
        const c = chip(`${tag}${usd === null ? "" : `  ${money(usd)}`}`, field === "sl" ? pal.loss : pal.gain);
        c.style.right = `${right}px`;
        c.style.top = `${py - 10}px`;
        c.style.pointerEvents = "auto";
        c.style.cursor = "ns-resize";
        c.title =
          field === "tp" ? "برای جابه‌جایی حد سود بکشید" : t.trailing ? "حد ضرر متحرک: با حرکت قیمت به سمت سود جلو می‌آید" : "برای جابه‌جایی حد ضرر بکشید";
        draggable(c);
        c.addEventListener("pointerdown", (e) => startDrag(e, { kind: "line", tradeId: t.id, field }));
        pad(py, (e) => startDrag(e, { kind: "line", tradeId: t.id, field }));
        frag.append(c);
      }
    }
    frag.prepend(...pads);
  }

  function syncDraftLines() {
    for (const l of draftLines) series.removePriceLine(l);
    draftLines = [];
    if (!draft) return;
    const p = dragPrices ?? { entry: draft.entry, sl: draft.sl, tp: draft.tp };
    const line = (price: number, color: string, title: string) =>
      series.createPriceLine({ price, color, lineVisible: false, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: "#fff", title, lineWidth: 1 });
    draftLines.push(line(p.tp, pal.gain, "TP"), line(p.sl, pal.loss, "SL"), line(p.entry, pal.accent, ""));
  }

  function makeRoom() {
    const ts = chart.timeScale();
    const lx = lastBarX();
    const { w } = plotBox();
    const range = ts.getVisibleLogicalRange();
    const spacing = ts.options().barSpacing;
    const need = Math.min(320, w * 0.4);
    if (lx === null || !range || lx < w - need) return;
    const shift = Math.ceil((lx - (w - need)) / spacing);
    ts.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift } as LogicalRange);
  }

  let lastSig = "";
  function signature() {
    const ts = chart.timeScale();
    const r = ts.getVisibleLogicalRange();
    const ps = series.priceToCoordinate(candles[candles.length - 1]?.close ?? 0);
    return `${r?.from.toFixed(3)}|${r?.to.toFixed(3)}|${ps}|${container.clientWidth}x${container.clientHeight}|${ts.width()}|${plotBox().h}|${chart.panes().length}`;
  }

  function render() {
    if (destroyed) return;
    syncDraftLines();
    overlay.style.bottom = "auto";
    overlay.style.height = `${plotBox().h}px`;
    overlay.replaceChildren();
    const frag = document.createDocumentFragment();
    renderTradeChips(frag);
    renderDraft(frag);
    overlay.append(frag);
    drawings.render();
    indicators.place();
    nav.place();
    lastSig = signature();
  }

  let raf = 0;
  const loop = () => {
    if (destroyed) return;
    if (!drag && signature() !== lastSig) render();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  applyTheme();

  return {
    load,
    update,
    drawings,
    indicators,
    setTrades(next: ChartTrade[]) {
      trades = next;
      if (!drag) drawTrades();
      render();
    },
    setDraft(next: DraftOrder | null) {
      const opened = !!next && !draft;
      draft = next;
      if (opened) makeRoom();
      render();
    },
    setAsk(price: number | null) {
      if (price === ask) return;
      ask = price;
      if (!drag) drawTrades();
    },
    setPalette(next: ChartPalette) {
      pal = next;
      applyTheme();
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      if (indicatorTimer) clearTimeout(indicatorTimer);
      nav.destroy();
      drawings.destroy();
      indicators.destroy();
      chart.remove();
      container.replaceChildren();
    },
  };
}
