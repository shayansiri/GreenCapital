import Image from "next/image";
import Link from "next/link";
import { faNum } from "@/lib/format";
import { shortUsd, usdText, type TargetSize } from "@/lib/target";
import { TargetIcon, TargetIconDefs } from "./icons";
import twin from "@/assets/target/twin.webp";
import "./target.css";

export function TargetTeaser({ sizes, starter }: { sizes: TargetSize[]; starter: TargetSize | null }) {
  if (!sizes.length) return null;
  const at = Math.max(0, sizes.findIndex((s) => s.popular));
  const shown = sizes[at];
  const prize = faNum(shown.prizeCents / 100);
  const pct = sizes.length > 1 ? (at / (sizes.length - 1)) * 100 : 0;
  const minPrice = Math.min(...sizes.map((s) => s.priceCents));
  const maxPrize = Math.max(...sizes.map((s) => s.prizeCents));
  return (
    <section className="tc tc-stage" style={{ padding: "3.5rem 0 4rem" }} aria-labelledby="tc-teaser-title">
      <TargetIconDefs />
      <div aria-hidden className="tc-glow gold" style={{ width: "46rem", height: "26rem", top: "-6rem", left: "50%", transform: "translateX(-50%)" }} />
      <div className="tc-wrap">
        <div className="tc-shine">
          <div className="tc-teaser">
            <div style={{ position: "relative", zIndex: 2 }}>
              <span className="tc-pill gold">
                <TargetIcon name="target" /> چالش هدف <span className="tc-new">جدید</span>
              </span>
              <h2 id="tc-teaser-title" className="tc-display">
                {prize} دلار بساز. دوباره بساز.
                <br />
                <span className="tc-gold">{prize} دلار بگیر.</span>
              </h2>
              <p>مدل تازه‌ی چالش گرین کپیتال: مبلغ هدف رو انتخاب کن، دو بار بهش برس و کل همون مبلغ رو به تتر بگیر. فقط یک قانون: حد ضرر ثابت.</p>
              <div className="tc-tags">
                <span>
                  از <b>{faNum(minPrice / 100)} دلار</b>
                </span>
                <span>
                  جایزه تا <b>{faNum(maxPrize / 100)} دلار</b>
                </span>
                <span>بدون حد ضرر روزانه</span>
                <span>بدون قانون ثبات</span>
              </div>
              <div className="tc-row">
                <Link href="/target-challenge" className="tc-btn gold">
                  آشنایی با چالش هدف <TargetIcon name="arrow" />
                </Link>
                {starter ? (
                  <Link href="/target-challenge#sizes" className="tc-btn ghost glass-dark">
                    چالش آشنایی {faNum(starter.priceCents / 100)} دلاری
                  </Link>
                ) : null}
              </div>
            </div>
            <div className="tc-teaser-art" aria-hidden>
              <Image className="target" src={twin} alt="" sizes="(min-width: 1024px) 360px, 60vw" />
              <div className="tc-burst">
                <small>جایزه تا</small>
                <b dir="ltr">{usdText(maxPrize)}</b>
              </div>
              <div className="tc-prize glass-dark">
                <div className="tc-float-head">
                  <span>سایز چالش</span>
                  <span dir="ltr" style={{ color: "var(--tc-gold-2)", fontWeight: 800 }}>
                    {shortUsd(shown.prizeCents)}
                  </span>
                </div>
                <div className="tc-track">
                  <i style={{ width: `${pct}%` }} />
                  <b style={{ right: `${pct}%` }} />
                </div>
                <div className="tc-stops">
                  {sizes.map((s, i) => (
                    <span key={s.id} className={i === at ? "on" : undefined} dir="ltr">
                      {shortUsd(s.prizeCents)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
