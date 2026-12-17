"use client";

import { useState } from "react";
import Link from "next/link";
import { faNum } from "@/lib/format";
import { shortUsd, TARGET_MONTHLY_LIMIT, usdText, type TargetSize } from "@/lib/target";
import { TargetIcon } from "./icons";

export function TargetSizePicker({ sizes, hrefs, initial }: { sizes: TargetSize[]; hrefs: Record<string, string>; initial: number }) {
  const [at, setAt] = useState(initial);
  const s = sizes[at];
  if (!s) return null;
  const pct = sizes.length > 1 ? (at / (sizes.length - 1)) * 100 : 0;
  const prize = faNum(s.prizeCents / 100);
  return (
    <div className="tc-pick">
      <div className="tc-ticket-glow">
        <div className="tc-ticket">
          <div className="tc-ticket-head">
            <span className="tc-pill gold">
              <TargetIcon name="ticket" /> بلیت چالش
            </span>
            <span className="serial">TC-{s.prizeCents / 100} · 2/2</span>
          </div>
          <div className="tc-ribbon" style={{ marginTop: "1rem" }}>
            <span>جایزه‌ی این چالش</span>
            <b className="tc-gold" dir="ltr">
              {usdText(s.prizeCents)}
            </b>
          </div>
          <h3 className="tc-display">
            {prize} دلار بساز. دوباره بساز.
            <br />
            <span className="tc-gold">{prize} دلار بگیر.</span>
          </h3>
          <div className="tc-perf" />
          <div className="stub">
            <div style={{ display: "grid", gap: "0.2rem" }}>
              <small>مرحله‌ها</small>
              <div className="tc-mini-track" style={{ width: "9rem" }} aria-label="مرحله چالش، مرحله پرداخت، جایزه">
                <i className="on" />
                <s className="on" />
                <i className="on" />
                <s />
                <i className="g" />
              </div>
            </div>
            <span className="tc-note">حداکثر {faNum(TARGET_MONTHLY_LIMIT)} خرید در ماه برای هر سایز</span>
          </div>
        </div>
      </div>
      <div className="tc-side">
        <div className="tc-goldbox tc-slider">
          <h4 className="tc-display">
            <span>سایز رو بکش و انتخاب کن</span>
            <span className="tc-ico sm">
              <TargetIcon name="size" />
            </span>
          </h4>
          <div className="tc-track">
            <i style={{ width: `${pct}%` }} />
            <b style={{ right: `${pct}%` }} />
            <input
              type="range"
              className="tc-range"
              min={0}
              max={sizes.length - 1}
              step={1}
              value={at}
              onChange={(e) => setAt(Number(e.target.value))}
              aria-label="جایزه چالش"
              aria-valuetext={`جایزه ${prize} دلار`}
            />
          </div>
          <div className="tc-stops">
            {sizes.map((x, i) => (
              <button key={x.id} type="button" className={i === at ? "on" : undefined} onClick={() => setAt(i)} aria-pressed={i === at}>
                {shortUsd(x.prizeCents)}
              </button>
            ))}
          </div>
          <div className="tc-limits">
            <div className="bad">
              <small>سقوط در</small>
              <b>−{usdText(s.lossCents)}</b>
              <em>حد ضرر ثابت، {faNum(s.lossPct, 2)}٪</em>
            </div>
            <div className="good" style={{ textAlign: "left" }}>
              <small>قبولی در</small>
              <b>+{usdText(s.prizeCents)}</b>
              <em>هدف هر مرحله، {faNum(s.targetPct, 2)}٪</em>
            </div>
          </div>
          <Link href={hrefs[s.id]} className="tc-btn mint wide">
            شروع چالش {prize} دلاری <TargetIcon name="arrow" />
          </Link>
        </div>
        <div className="tc-minis">
          <div className="tc-goldbox tc-mini">
            <small>هزینه یک‌باره</small>
            <b className="tc-gold" dir="ltr">
              {usdText(s.priceCents)}
            </b>
            <span>بدون تمدید ماهانه</span>
          </div>
          <div className="tc-goldbox tc-mini">
            <small>ریسک هم‌زمان</small>
            <b dir="ltr">{s.riskCents !== null ? usdText(s.riskCents) : "—"}</b>
            <span>{s.riskPct !== null ? `حداکثر ${faNum(s.riskPct, 2)}٪ در معاملات باز` : "بدون سقف"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
