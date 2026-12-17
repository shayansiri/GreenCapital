"use client";

import { useState } from "react";
import { faNum, money } from "@/lib/format";

export type RevenuePoint = { label: string; fullLabel: string; cents: number; orders: number };

const W = 720;
const H = 230;
const PAD = { l: 52, r: 8, t: 14, b: 30 };

function niceStep(max: number) {
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

export function RevenueChart({ points }: { points: RevenuePoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const maxDollars = Math.max(1, ...points.map((p) => p.cents / 100));
  const step = niceStep(maxDollars);
  const top = Math.ceil(maxDollars / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);

  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const band = plotW / points.length;
  const barW = Math.min(24, band * 0.62);
  const y = (dollars: number) => PAD.t + plotH - (dollars / top) * plotH;
  const x = (i: number) => PAD.l + i * band + band / 2;

  const active = hover != null ? points[hover] : null;

  return (
    <div className="relative" dir="ltr">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-label={`درآمد روزانه ${faNum(points.length)} روز اخیر`}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
            <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--muted)">
              {faNum(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const dollars = p.cents / 100;
          const h = Math.max(0, y(0) - y(dollars));
          const bx = x(i) - barW / 2;
          const r = Math.min(4, h);
          const fill = hover === i ? "var(--brand-strong)" : "var(--brand)";
          return (
            <g key={i}>
              {h > 0 ? (
                <path
                  d={`M${bx} ${y(0)}V${y(dollars) + r}Q${bx} ${y(dollars)} ${bx + r} ${y(dollars)}H${bx + barW - r}Q${bx + barW} ${y(dollars)} ${bx + barW} ${y(dollars) + r}V${y(0)}Z`}
                  fill={fill}
                  opacity={hover == null || hover === i ? 1 : 0.55}
                />
              ) : null}
              {(i % 5 === 0 || i === points.length - 1) && (
                <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">
                  {p.label}
                </text>
              )}
              <rect
                x={PAD.l + i * band}
                y={PAD.t}
                width={band}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                aria-label={`${p.fullLabel}: ${money(p.cents)}`}
              />
            </g>
          );
        })}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" strokeWidth="1" />
      </svg>
      {active && hover != null ? (
        <div
          className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-card"
          style={{ left: `${(x(hover) / W) * 100}%` }}
          dir="rtl"
        >
          <div className="text-muted">{active.fullLabel}</div>
          <div className="mt-0.5 font-semibold text-ink">{money(active.cents)}</div>
          <div className="text-muted">{faNum(active.orders)} سفارش</div>
        </div>
      ) : null}
      <table className="sr-only">
        <caption>درآمد روزانه</caption>
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <th>{p.fullLabel}</th>
              <td>{money(p.cents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
