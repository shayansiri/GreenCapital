import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { listPlans } from "@/server/services/plans";
import { revealPassword } from "@/server/services/accounts";
import { myTargetChallenges, targetLimitReason, type TargetChallenge, type TargetRound } from "@/server/services/target";
import { TargetIcon, TargetIconDefs, TargetIconTile } from "@/components/target/icons";
import { CopyField } from "@/components/ui/copy-field";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/cn";
import { faDate, faId, faNum } from "@/lib/format";
import { TARGET_MONTHLY_LIMIT, TARGET_ROUND_DAYS, shortUsd, targetSizeOf, usdText } from "@/lib/target";
import { PLATFORM } from "@/config/business";
import twin from "@/assets/target/twin.webp";
import "@/components/target/target.css";

export const metadata: Metadata = { title: "چالش هدف" };

const DAY = 86_400_000;
const ROUND_NAME = { target1: "مرحله ۱، چالش", target2: "مرحله ۲، پرداخت" } as const;

const signedUsd = (cents: number) => `${cents < 0 ? "−" : "+"}${usdText(Math.round(Math.abs(cents) / 100) * 100)}`;

function stageOf(c: TargetChallenge) {
  const first = c.rounds.find((r) => r.phase === "target1");
  const payout = c.rounds.find((r) => r.phase === "target2");
  const current = (payout ?? first)!;
  const paid = payout?.status === "closed" || c.prize?.status === "approved";
  const prizeAsked = !!c.prize && (c.prize.status === "open" || c.prize.status === "in_review");
  const won = payout?.status === "passed" || paid;
  return { first, payout, current, paid, prizeAsked, won };
}

function MiniTrack({ c }: { c: TargetChallenge }) {
  const { first, payout, paid, won } = stageOf(c);
  const firstFailed = first?.status === "failed";
  const payoutFailed = payout?.status === "failed";
  return (
    <div className="tc-mini-track" style={{ marginTop: "0.5rem", width: "8rem" }} aria-hidden>
      <i className={firstFailed ? "x" : "on"} />
      <s className={payout ? "on" : undefined} />
      <i className={payoutFailed ? "x" : payout ? "on" : undefined} />
      <s className={won ? "on" : undefined} />
      <i className={paid ? "g" : won ? "on" : undefined} />
    </div>
  );
}

function Gauge({ c, round }: { c: TargetChallenge; round: TargetRound }) {
  const start = round.startingBalance * 100;
  const now = round.equityCents ?? round.balanceCents ?? start;
  const pnl = now - start;
  const span = c.lossCents + c.targetCents || 1;
  const zero = (c.lossCents / span) * 100;
  const fill = (Math.min(Math.abs(pnl), pnl < 0 ? c.lossCents : c.targetCents) / span) * 100;
  return (
    <div>
      <div className="tc-acc-head">
        <span className={cn("tc-state", round.phase === "target2" ? "pay" : "run")}>{ROUND_NAME[round.phase as keyof typeof ROUND_NAME]}</span>
        <span className="tc-pnl-num" style={{ color: pnl < 0 ? "var(--bad)" : pnl > 0 ? "var(--good)" : "var(--muted)" }}>
          {pnl === 0 ? "$0" : signedUsd(pnl)}
        </span>
      </div>
      <div
        className={cn("tc-gauge", pnl < 0 && "down")}
        style={{ "--zero": `${zero.toFixed(1)}%`, "--fill": `${fill.toFixed(1)}%` } as React.CSSProperties}
        role="meter"
        aria-label={`سود و زیان ${ROUND_NAME[round.phase as keyof typeof ROUND_NAME]}`}
        aria-valuemin={-c.lossCents / 100}
        aria-valuemax={c.targetCents / 100}
        aria-valuenow={Math.round(pnl / 100)}
      >
        <em />
        <i />
        <b />
      </div>
      <div className="tc-gauge-ends">
        <span className="bad" dir="rtl">
          حد ضرر <bdi dir="ltr">−{usdText(c.lossCents)}</bdi>
        </span>
        <span className="good" dir="rtl">
          هدف <bdi dir="ltr">+{usdText(c.targetCents)}</bdi>
        </span>
      </div>
    </div>
  );
}

function ChallengeRow({ c, now }: { c: TargetChallenge; now: number }) {
  const { current, paid, prizeAsked, won } = stageOf(c);
  const live = current.status === "active";
  const daysLeft = live && current.endsAt ? Math.max(0, Math.ceil((current.endsAt - now) / DAY)) : null;
  const where = paid
    ? "پایان یافته"
    : won
      ? "به هدف رسید"
      : current.status === "awaiting_credentials"
        ? "در انتظار تحویل حساب"
        : daysLeft !== null
          ? `${faNum(daysLeft)} روز مانده`
          : "پایان یافته";
  const password = live ? revealPassword(current) : null;

  let middle: React.ReactNode;
  let action: React.ReactNode = null;
  if (paid) {
    const amount = c.prize?.amountCents ?? c.prizeCents;
    middle = (
      <Outcome icon="fast" title={`${faNum(amount / 100, 2)} تتر جایزه پرداخت شد`} detail={current.statusNote ?? `حساب پس از پرداخت جایزه بسته شد.`} />
    );
    action = (
      <span className="tc-state paid">
        <TargetIcon name="check" /> جایزه پرداخت شد
      </span>
    );
  } else if (won && prizeAsked && c.prize) {
    middle = <Outcome icon="prize" title="درخواست جایزه ثبت شد" detail={`تیکت ${faId(c.prize.number)} در حال بررسی است؛ جایزه به کیف پول تترت واریز می‌شود.`} />;
    action = (
      <Link href={`/dashboard/tickets/${c.prize.ticketId}`} className="tc-btn ghost sm">
        مشاهده تیکت
      </Link>
    );
  } else if (won) {
    const rejected = c.prize?.status === "rejected";
    middle = (
      <Outcome
        icon="prize"
        title={
          <>
            به هدف رسیدی! <bdi dir="ltr">{usdText(c.prizeCents)}</bdi> جایزه آماده دریافت است
          </>
        }
        detail={rejected ? "درخواست قبلی رد شد؛ دلیلش را در تیکت ببین و دوباره درخواست بده." : "درخواست جایزه را ثبت کن؛ پس از احراز هویت به کیف پول تترت واریز می‌شود."}
      />
    );
    action = (
      <Link href={`/dashboard/tickets/new?type=target_prize&account=${current.id}`} className="tc-btn gold sm">
        دریافت جایزه <TargetIcon name="arrow" />
      </Link>
    );
  } else if (current.status === "failed") {
    middle = (
      <div>
        <div className="tc-acc-head">
          <span className="tc-state off">{ROUND_NAME[current.phase as keyof typeof ROUND_NAME]}، ناموفق</span>
          <span style={{ color: "var(--muted)" }}>{faDate(current.failedAt)}</span>
        </div>
        <p style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.8, color: "var(--ink-2)" }}>{current.statusNote ?? "یکی از قوانین چالش نقض شد."}</p>
      </div>
    );
    action = (
      <Link href={`/dashboard/new-challenge?plan=${c.planId}`} className="tc-btn mint sm">
        دوباره امتحان کن
      </Link>
    );
  } else if (current.status === "awaiting_credentials") {
    middle = (
      <div>
        <div className="tc-acc-head">
          <span className="tc-state wait">{ROUND_NAME[current.phase as keyof typeof ROUND_NAME]}</span>
        </div>
        <p style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.8, color: "var(--ink-2)" }}>حساب این مرحله در حال آماده شدن است و به‌زودی همین‌جا نمایش داده می‌شود.</p>
      </div>
    );
  } else {
    middle = <Gauge c={c} round={current} />;
    action = (
      <Link href={`/trade/${current.id}`} className="tc-btn mint sm">
        ورود به {PLATFORM.name}
      </Link>
    );
  }

  return (
    <div className="tc-acc">
      <div className="who">
        <b>{c.planName}</b>
        <span>
          {current.login ? (
            <>
              <bdi>#{current.login}</bdi>،{" "}
            </>
          ) : null}
          {where}
        </span>
        <MiniTrack c={c} />
      </div>
      {middle}
      <div className="act">{action}</div>
      {live && current.login ? (
        <div className="tc-acc-creds">
          <CopyField label="نام کاربری (شماره حساب)" value={current.login} />
          <CopyField label="رمز عبور پلتفرم" value={password ?? "—"} secret />
        </div>
      ) : null}
    </div>
  );
}

function Outcome({ icon, title, detail }: { icon: "fast" | "prize"; title: React.ReactNode; detail: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
      <TargetIconTile name={icon} small />
      <div style={{ lineHeight: 1.6 }}>
        <b style={{ fontSize: "0.9rem" }}>{title}</b>
        <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{detail}</div>
      </div>
    </div>
  );
}

export default async function TargetDashboardPage({ searchParams }: { searchParams: Promise<{ purchased?: string }> }) {
  const user = await requireUser();
  const { purchased } = await searchParams;
  const [plans, challenges] = await Promise.all([listPlans(db, { activeOnly: true, kind: "target" }), myTargetChallenges(db, user.id)]);
  const reasons = new Map(await Promise.all(plans.map(async (p) => [p.id, await targetLimitReason(db, user.id, p)] as const)));
  const all = plans.map(targetSizeOf);
  const starter = all.find((s) => s.once) ?? null;
  const sizes = all.filter((s) => !s.once);
  const now = Date.now();
  const bought = purchased ? challenges.find((c) => c.orderId === purchased) : undefined;
  const boughtRound = bought?.rounds.find((r) => r.phase === "target1");
  const rank = (c: TargetChallenge) => {
    const { current, paid, won } = stageOf(c);
    return current.status === "active" || current.status === "awaiting_credentials" ? 0 : won && !paid ? 1 : 2;
  };
  const sorted = [...challenges].sort((a, b) => rank(a) - rank(b));

  return (
    <div className="tc tc-dash">
      <TargetIconDefs />
      {bought ? (
        <Notice>
          پرداخت انجام شد و {bought.planName} فعال است.{" "}
          {boughtRound?.login ? (
            <>
              حساب مرحله چالش با شماره <bdi className="font-mono">{boughtRound.login}</bdi> آماده معامله است.
            </>
          ) : (
            "حساب مرحله چالش به‌زودی آماده می‌شود."
          )}
        </Notice>
      ) : null}

      <header className="tc-dhead tc-stage">
        <div aria-hidden className="tc-glow gold" style={{ width: "30rem", height: "30rem", top: "-14rem", left: "-6rem" }} />
        <div style={{ position: "relative" }}>
          <span className="tc-pill gold">
            <TargetIcon name="target" /> چالش هدف <span className="tc-new">جدید</span>
          </span>
          <h1 className="tc-display">
            به هدفت بزن، <span className="tc-gold">جایزه‌ت رو بگیر</span>
          </h1>
          <p>
            یک هدف، دو مرحله، یک قانون. مبلغ هدف رو انتخاب کن؛ بعد از مرحله پرداخت، کل مبلغ به تتر واریز می‌شه. هر مرحله {faNum(TARGET_ROUND_DAYS)} روز
            مهلت داره و حد ضرر روزانه نداره.{" "}
            <Link href="/target-challenge" style={{ color: "var(--tc-gold-2)", fontWeight: 700 }}>
              قوانین کامل
            </Link>
          </p>
        </div>
        <Image src={twin} alt="" priority sizes="12rem" />
      </header>

      {starter ? (
        reasons.get(starter.id) ? null : (
          <div className="tc-coupon">
            <TargetIconTile name="ticket" />
            <div>
              <small>فقط یک بار برای هر نفر</small>
              <h3 className="tc-display">
                چالش آشنایی <span className="tc-gold">{faNum(starter.priceCents / 100)} دلاری</span>
              </h3>
              <p>
                {faNum(starter.prizeCents / 100)} دلار بساز، دوباره بساز، {faNum(starter.prizeCents / 100)} دلار بگیر؛ بهترین راه برای شروع.
              </p>
            </div>
            <div className="go">
              <Link href={`/dashboard/new-challenge?plan=${starter.id}`} className="tc-btn gold sm" style={{ height: "2.6rem", fontSize: "0.9rem" }}>
                شروع با {faNum(starter.priceCents / 100)} دلار <TargetIcon name="arrow" />
              </Link>
              <span className="serial">TRY-{String(starter.priceCents / 100).padStart(3, "0")}</span>
            </div>
          </div>
        )
      ) : null}

      {sizes.length ? (
        <section aria-labelledby="tc-buy-title">
          <h2 id="tc-buy-title" className="tc-display">
            خرید چالش هدف
          </h2>
          <div className="tc-buy">
            {sizes.map((s) => {
              const reason = reasons.get(s.id);
              return (
                <div key={s.id} className={cn("tc-size", s.popular && "pop")}>
                  {s.popular ? <span className="tag tc-new">محبوب</span> : null}
                  <h4>جایزه</h4>
                  <div className={cn("prize", s.popular && "tc-gold")}>{shortUsd(s.prizeCents)}</div>
                  <dl>
                    <div>
                      <dt>حد ضرر ثابت</dt>
                      <dd>−{usdText(s.lossCents)}</dd>
                    </div>
                    <div>
                      <dt>ریسک هم‌زمان</dt>
                      <dd>{s.riskCents !== null ? usdText(s.riskCents) : "—"}</dd>
                    </div>
                    <div>
                      <dt>هزینه</dt>
                      <dd>{usdText(s.priceCents)}</dd>
                    </div>
                  </dl>
                  {reason ? (
                    <>
                      <span className={cn("tc-btn wide disabled", s.popular ? "gold" : "mint")} aria-disabled="true">
                        خرید
                      </span>
                      <p className="tc-size-why">{reason}</p>
                    </>
                  ) : (
                    <Link href={`/dashboard/new-challenge?plan=${s.id}`} className={cn("tc-btn wide", s.popular ? "gold" : "mint")}>
                      خرید
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
          <p className="tc-buy-note">
            از هر سایز حداکثر {faNum(TARGET_MONTHLY_LIMIT)} بار در ۳۰ روز. ریسک هم‌زمان روی آخرین بالانس حساب می‌شه؛ عدد بالا برای روز اوله.
          </p>
        </section>
      ) : null}

      <section className="tc-mine" aria-labelledby="tc-mine-title">
        <h3 id="tc-mine-title" className="tc-display">
          چالش‌های هدف من
        </h3>
        {sorted.length ? (
          sorted.map((c) => <ChallengeRow key={c.orderId} c={c} now={now} />)
        ) : (
          <p className="tc-empty">
            هنوز چالش هدفی نخریدی. یکی از سایزهای بالا رو انتخاب کن؛ حساب مرحله اول همون لحظه تحویل می‌شه و می‌تونی در {PLATFORM.name} شروع کنی.
          </p>
        )}
      </section>
    </div>
  );
}
