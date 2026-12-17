"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

type Layout = { cols: number[] | null; pad: number | null };

const NONE: Layout = { cols: null, pad: null };
const MIN_COL = 48;
const MIN_PAD = 2;
const MAX_PAD = 32;
const EDGE = 5;
const EVENT = "sabz:table-layout";
const HINT = {
  col: "برای تغییر عرض ستون بکشید؛ دوبار کلیک: اندازه اولیه",
  row: "برای تغییر ارتفاع ردیف‌ها بکشید؛ دوبار کلیک: اندازه اولیه",
};

const storageKey = (id: string) => `sabz.table.${id}${window.matchMedia("(max-width: 639px)").matches ? ".narrow" : ""}`;

function readLayout(id: string, columns: number): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(id)) ?? "null") as Partial<Layout> | null;
    if (!saved) return NONE;
    const cols = Array.isArray(saved.cols) && saved.cols.length === columns && saved.cols.every((w) => Number.isFinite(w) && w >= MIN_COL) ? saved.cols : null;
    const pad = typeof saved.pad === "number" && saved.pad >= MIN_PAD && saved.pad <= MAX_PAD ? saved.pad : null;
    return { cols, pad };
  } catch {
    return NONE;
  }
}

function saveLayout(id: string, layout: Layout) {
  try {
    if (!layout.cols && layout.pad === null) localStorage.removeItem(storageKey(id));
    else localStorage.setItem(storageKey(id), JSON.stringify(layout));
  } catch {
  }
}

function layoutCss(id: string, { cols, pad }: Layout) {
  const t = `[data-adjust="${id}"] table`;
  const rules: string[] = [];
  if (cols) {
    rules.push(`${t}{table-layout:fixed;width:${cols.reduce((a, b) => a + b, 0)}px}`);
    rules.push(`${t} th,${t} td{overflow:hidden;text-overflow:ellipsis}`);
    cols.forEach((w, i) => rules.push(`${t}>thead>tr>th:nth-child(${i + 1}){width:${w}px}`));
  }
  if (pad !== null) rules.push(`${t}>tbody>tr>td{padding-top:${pad}px;padding-bottom:${pad}px}`);
  return rules.join("\n");
}

export function AdjustableTable({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>(NONE);
  const current = useRef(layout);
  current.current = layout;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const heads = () => Array.from(el.querySelector("table")?.tHead?.rows[0]?.cells ?? []);
    const rtl = () => getComputedStyle(el).direction === "rtl";
    const show = (next: Layout) => {
      current.current = next;
      setLayout(next);
    };
    const keep = (next: Layout) => {
      show(next);
      saveLayout(id, next);
      window.dispatchEvent(new CustomEvent(EVENT, { detail: { id, layout: next, from: el } }));
    };
    show(readLayout(id, heads().length));

    type Zone = { kind: "col"; index: number } | { kind: "row" };
    const zoneAt = (e: MouseEvent): Zone | null => {
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const th = target?.closest("th");
      if (th && el.contains(th) && th.closest("thead")) {
        const right = !rtl();
        const index = heads().findIndex((cell) => {
          const r = cell.getBoundingClientRect();
          return Math.abs(e.clientX - (right ? r.right : r.left)) <= EDGE && e.clientY >= r.top && e.clientY <= r.bottom;
        });
        return index >= 0 ? { kind: "col", index } : null;
      }
      const tr = target?.closest("tr");
      if (tr && el.contains(tr) && tr.closest("tbody")) {
        const r = tr.getBoundingClientRect();
        if (r.bottom - e.clientY < EDGE || (e.clientY - r.top < 3 && tr.previousElementSibling)) return { kind: "row" };
      }
      return null;
    };

    let drag: { kind: "col"; index: number; x: number; widths: number[] } | { kind: "row"; y: number; pad: number } | null = null;
    let moved = false;

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === "touch") return;
      const zone = zoneAt(e);
      if (!zone) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      moved = false;
      if (zone.kind === "col") {
        const cells = heads();
        const saved = current.current.cols;
        const widths = saved && saved.length === cells.length ? [...saved] : cells.map((c) => Math.ceil(c.getBoundingClientRect().width));
        drag = { kind: "col", index: zone.index, x: e.clientX, widths };
      } else {
        const td = el.querySelector("tbody td");
        drag = { kind: "row", y: e.clientY, pad: current.current.pad ?? (td ? parseFloat(getComputedStyle(td).paddingTop) : 12) };
      }
      document.documentElement.dataset.resizing = drag.kind;
    };
    const onMove = (e: PointerEvent) => {
      if (drag) {
        moved = true;
        if (drag.kind === "col") {
          const dx = (e.clientX - drag.x) * (rtl() ? -1 : 1);
          const cols = [...drag.widths];
          cols[drag.index] = Math.max(MIN_COL, Math.round(drag.widths[drag.index] + dx));
          show({ ...current.current, cols });
        } else {
          const pad = Math.min(MAX_PAD, Math.max(MIN_PAD, Math.round(drag.pad + (e.clientY - drag.y) / 2)));
          show({ ...current.current, pad });
        }
        return;
      }
      const zone = e.pointerType === "touch" ? null : zoneAt(e);
      const kind = zone?.kind ?? "";
      if (el.dataset.zone !== kind) {
        el.dataset.zone = kind;
        el.title = zone ? HINT[zone.kind] : "";
      }
    };
    const onUp = () => {
      if (!drag) return;
      drag = null;
      delete document.documentElement.dataset.resizing;
      if (moved) keep(current.current);
    };
    const onClick = (e: MouseEvent) => {
      if (!moved) return;
      moved = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const onDouble = (e: MouseEvent) => {
      const zone = zoneAt(e);
      if (!zone) return;
      e.preventDefault();
      keep(zone.kind === "col" ? { ...current.current, cols: null } : { ...current.current, pad: null });
    };
    const onLeave = () => {
      el.dataset.zone = "";
      el.title = "";
    };
    const onOther = (e: Event) => {
      const { detail } = e as CustomEvent<{ id: string; layout: Layout; from: Element }>;
      if (detail.id === id && detail.from !== el) show(detail.layout.cols && detail.layout.cols.length !== heads().length ? { ...detail.layout, cols: null } : detail.layout);
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("click", onClick, true);
    el.addEventListener("dblclick", onDouble);
    window.addEventListener(EVENT, onOther);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("click", onClick, true);
      el.removeEventListener("dblclick", onDouble);
      window.removeEventListener(EVENT, onOther);
      delete document.documentElement.dataset.resizing;
    };
  }, [id]);

  const css = layoutCss(id, layout);
  return (
    <div ref={box} data-adjust={id} className={cn("table-wrap", className)}>
      {css ? <style>{css}</style> : null}
      {children}
    </div>
  );
}
