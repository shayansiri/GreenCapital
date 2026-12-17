"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, FlaskConical, Gauge, LogOut, Radio } from "lucide-react";
import { riskPctText } from "@/lib/risk-rules";
import type { AccountSnapshot } from "@/server/trading/engine";
import { LogoMark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, PHASE_LABEL } from "@/lib/labels";
import { cn } from "@/lib/cn";
import { usdCents } from "./format";
import { NewsStrip } from "./news-strip";

function Stat({ label, value, tone, title }: { label: string; value: string; tone?: "good" | "bad"; title?: string }) {
  return (
    <div className="min-w-0" title={title}>
      <div className="text-[11px] text-on-evergreen-muted">{label}</div>
      <div className={cn("font-mono text-sm font-semibold tabular-nums", tone === "good" && "text-mint", tone === "bad" && "text-[#f5a39b]")} dir="ltr">
        {value}
      </div>
    </div>
  );
}

function Rule({ label, used, total, note, title, good }: { label: string; used: number; total: number; note: string; title?: string; good?: boolean }) {
  const f = total > 0 ? Math.max(0, Math.min(1, used / total)) : 0;
  const tone = good ? (f >= 1 ? "bg-mint" : "bg-[#e5ad45]") : f >= 0.8 ? "bg-[#f07a70]" : f >= 0.5 ? "bg-[#e5ad45]" : "bg-mint";
  return (
    <div className="min-w-[9rem]" title={title}>
      <div className="flex justify-between gap-2 text-[11px]">
        <span className="text-on-evergreen-muted">{label}</span>
        <span className="font-mono text-on-evergreen" dir="ltr">
          {note}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/12">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${f * 100}%` }} />
      </div>
    </div>
  );
}

export function AccountBar({
  account,
  connected,
  simulated,
  exitHref,
  exitLabel,
  leverageNote,
  onLogout,
  symbolPicker,
}: {
  account: AccountSnapshot;
  connected: boolean;
  simulated: boolean;
  exitHref: string;
  exitLabel: string;
  leverageNote: string;
  onLogout?: () => void;
  symbolPicker?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const equity = account.equityCents ?? account.balanceCents;
  const floating = equity - account.balanceCents;
  const dailyAllowance = account.dayStartCents - account.floors.daily;
  const totalAllowance = account.startCents - account.floors.total;
  const dailyUsed = Math.max(0, account.dayStartCents - equity);
  const totalUsed = Math.max(0, account.startCents - equity);
  const target = account.rules.target;
  const targetCents = target ? Math.round((account.startCents * target) / 100) : 0;
  const gained = account.balanceCents - account.startCents;
  const capAllowance = account.profitCapCents === null ? 0 : account.profitCapCents - account.dayStartCents;
  const capUsed = account.capReachedToday ? capAllowance : Math.max(0, equity - account.dayStartCents);
  const floatingRisk = account.floatingRisk;
  const floatingUsed = Math.max(0, account.balanceCents - equity);
  const targetRound = account.phase === "target1" || account.phase === "target2";
  const daysLeft = account.roundEndsAt !== null ? Math.max(0, Math.ceil((account.roundEndsAt - Date.now()) / 86_400_000)) : null;
  const hasDaily = account.rules.maxDailyLoss < 100;

  const feed = simulated ? (
    <span className="inline-flex items-center gap-1 text-[#e5ad45]">
      <FlaskConical className="size-3" aria-hidden />
      قیمت‌های آزمایشی (شبیه‌سازی)
    </span>
  ) : (
    <span className="inline-flex items-center gap-1">
      <Radio className={cn("size-3", connected ? "text-mint" : "text-[#f5a39b]")} aria-hidden />
      {connected ? "قیمت زنده" : "در حال اتصال…"}
    </span>
  );
  const stats = (
    <>
      <Stat label="بالانس" value={usdCents(account.balanceCents)} />
      <Stat label="اکوییتی" value={usdCents(account.equityCents)} />
      <Stat label="سود/زیان باز" value={usdCents(floating, true)} tone={floating > 0 ? "good" : floating < 0 ? "bad" : undefined} />
      <Stat label="مارجین آزاد" value={usdCents(account.freeMarginCents)} />
      <Stat label="اهرم" value={`1:${account.rules.leverage}`} title={leverageNote} />
    </>
  );
  const demo = account.phase === "demo";
  const demoNote = (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="rounded-full bg-mint/15 px-2 py-0.5 text-xs font-semibold text-mint">حساب دمو</span>
      موجودی آزمایشی با اسپرد و کمیسیون واقعی پلتفرم؛ وقتی موجودی به صفر برسد، دوباره <span dir="ltr">{usdCents(account.startCents)}</span> شارژ می‌شود.
    </span>
  );
  const tour = account.tournament;
  const tourLimits =
    tour && (account.rules.maxDailyLoss < 100 || account.rules.maxTotalLoss < 100) ? (
      <>
        {account.rules.maxDailyLoss < 100 ? (
          <Rule
            label={`حد ضرر روزانه ${account.rules.maxDailyLoss.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪`}
            used={dailyUsed}
            total={dailyAllowance}
            note={`${usdCents(dailyUsed)} / ${usdCents(dailyAllowance)}`}
          />
        ) : null}
        {account.rules.maxTotalLoss < 100 ? (
          <Rule
            label={`حد ضرر کلی ${account.rules.maxTotalLoss.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪`}
            used={totalUsed}
            total={totalAllowance}
            note={`${usdCents(totalUsed)} / ${usdCents(totalAllowance)}`}
          />
        ) : null}
      </>
    ) : null;
  const tourNote = tour ? (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold text-gold">{tour.name}</span>
      <span>
        پایان:{" "}
        {new Date(tour.endsAt).toLocaleString("fa-IR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" })}
      </span>
      <span>
        دراودان کل <span dir="ltr">{tour.maxDrawdownPct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪</span> · روزانه{" "}
        <span dir="ltr">{tour.maxDailyDrawdownPct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪</span> · تریلینگ{" "}
        <span dir="ltr">{tour.maxTrailingDrawdownPct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪</span>
      </span>
      <Link href="/dashboard/tournaments" className="text-mint hover:underline">
        رتبه‌بندی و شروط
      </Link>
    </span>
  ) : null;
  const rules = (
    <>
      {hasDaily ? (
        <Rule label="حد ضرر روزانه" used={dailyUsed} total={dailyAllowance} note={`${usdCents(dailyUsed)} / ${usdCents(dailyAllowance)}`} />
      ) : null}
      <Rule label={targetRound ? "حد ضرر ثابت" : "حد ضرر کلی"} used={totalUsed} total={totalAllowance} note={`${usdCents(totalUsed)} / ${usdCents(totalAllowance)}`} />
      {floatingRisk ? (
        <Rule
          label={`ریسک شناور ${riskPctText(floatingRisk.pct)}`}
          used={floatingUsed}
          total={floatingRisk.limitCents}
          note={`${usdCents(floatingUsed)} / ${usdCents(floatingRisk.limitCents)}`}
          title={`ضرر شناور پوزیشن‌های باز (همراه با کمیسیون) نباید به ${riskPctText(floatingRisk.pct)} آخرین بالانس برسد؛ با رسیدن به آن همه پوزیشن‌های باز بسته می‌شوند${floatingRisk.action === "fail" ? " و حساب ناموفق می‌شود" : ""}`}
        />
      ) : null}
      {account.profitCapPct !== null ? (
        <Rule
          label={`سقف سود روزانه ${riskPctText(account.profitCapPct)}`}
          used={capUsed}
          total={capAllowance}
          note={account.capReachedToday ? "رسید · تا فردا" : `${usdCents(capUsed)} / ${usdCents(capAllowance)}`}
          title={`وقتی اکوییتی نسبت به بالانس ابتدای روز ${riskPctText(account.profitCapPct)} سود کند، همه معاملات بسته و سود بیشتر کسر می‌شود`}
        />
      ) : null}
      {target && targetRound ? (
        <Rule
          label={daysLeft !== null ? `هدف · ${daysLeft.toLocaleString("fa-IR")} روز مانده` : "هدف"}
          used={Math.max(0, equity - account.startCents)}
          total={targetCents}
          note={`${usdCents(Math.max(0, equity - account.startCents))} / ${usdCents(targetCents)}`}
          title="با رسیدن اکوییتی به هدف، همه معاملات بسته و این مرحله خودکار پاس می‌شود"
          good
        />
      ) : target ? (
        <Rule
          label={`هدف سود · ${account.tradingDays}/${account.rules.minTradingDays} روز`}
          used={Math.max(0, gained)}
          total={targetCents}
          note={account.targetReachedAt ? "رسید ✓" : `${usdCents(Math.max(0, gained))} / ${usdCents(targetCents)}`}
          good
        />
      ) : null}
    </>
  );

  return (
    <header className="relative z-30 bg-evergreen text-on-evergreen">
      <div className="flex items-center gap-x-5 gap-y-2 px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 lg:gap-3">
          <Link
            href={exitHref}
            aria-label={exitLabel}
            title={exitLabel}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/8 hover:bg-white/14 lg:hidden"
          >
            <ArrowRight className="size-4" aria-hidden />
          </Link>
          <LogoMark className="hidden size-7 text-mint lg:block" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold" dir="ltr">
                #{account.login}
              </span>
              <Badge tone={ACCOUNT_STATUS_TONE[account.status]} className="!py-0 max-sm:hidden">
                {PHASE_LABEL[account.phase]} · {ACCOUNT_STATUS_LABEL[account.status]}
              </Badge>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-on-evergreen-muted max-lg:hidden">{feed}</div>
            <div className="truncate text-[11px] text-on-evergreen-muted sm:hidden">{PHASE_LABEL[account.phase]}</div>
          </div>
        </div>

        <div className="hidden flex-wrap items-center gap-x-4 gap-y-1 lg:flex">{stats}</div>

        <div className="ms-auto flex shrink-0 items-center gap-1">
          {symbolPicker ? <div className="lg:hidden">{symbolPicker}</div> : null}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="account-panel"
            aria-label={open ? "بستن اطلاعات حساب" : "اطلاعات حساب و حد ضرر"}
            className={cn(
              "inline-flex h-9 items-center gap-1 rounded-lg px-2 text-sm hover:bg-white/14 lg:hidden",
              open ? "bg-white/14" : "bg-white/8",
            )}
          >
            <Gauge className="size-4" aria-hidden />
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
          </button>
          <Link
            href={exitHref}
            className="hidden h-9 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-sm hover:bg-white/14 lg:inline-flex"
          >
            <ArrowRight className="size-4" aria-hidden />
            {exitLabel}
          </Link>
          <div className="max-lg:hidden">
            <ThemeToggle />
          </div>
          {onLogout ? (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-white/8 max-lg:hidden"
              aria-label="خروج از پلتفرم"
              title="خروج"
            >
              <LogOut className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      {demo || tourNote ? (
        <div className="hidden border-t border-white/8 px-4 py-2 text-sm text-on-evergreen-muted lg:block">{tourNote ?? demoNote}</div>
      ) : null}
      {tourLimits ? <div className="hidden gap-x-6 border-t border-white/8 px-4 py-2 lg:grid lg:grid-cols-4">{tourLimits}</div> : null}
      {demo || tourNote ? null : (
        <div className="hidden gap-x-6 border-t border-white/8 px-4 py-2 lg:grid lg:grid-cols-4">{rules}</div>
      )}
      {account.news?.length ? <NewsStrip news={account.news} now={Date.now()} /> : null}

      {open ? (
        <div
          id="account-panel"
          className="absolute inset-x-0 top-full grid max-h-[75dvh] gap-4 overflow-y-auto border-t border-white/10 bg-evergreen px-3 pt-3 pb-4 shadow-[0_24px_40px_-16px_rgb(0_0_0/0.6)] lg:hidden"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] text-on-evergreen-muted">
            <Badge tone={ACCOUNT_STATUS_TONE[account.status]} className="!py-0">
              {PHASE_LABEL[account.phase]} · {ACCOUNT_STATUS_LABEL[account.status]}
            </Badge>
            {feed}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">{stats}</div>
          {tourLimits ? <div className="grid gap-3 border-t border-white/10 pt-3 sm:grid-cols-2">{tourLimits}</div> : null}
          {demo || tourNote ? (
            <div className="border-t border-white/10 pt-3 text-sm leading-7 text-on-evergreen-muted">{tourNote ?? demoNote}</div>
          ) : (
            <div className="grid gap-3 border-t border-white/10 pt-3 sm:grid-cols-2">{rules}</div>
          )}
          <div className="flex items-center gap-2 border-t border-white/10 pt-3">
            <Link href={exitHref} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/10 px-3 text-sm hover:bg-white/16">
              <ArrowRight className="size-4" aria-hidden />
              {exitLabel}
            </Link>
            <ThemeToggle />
            {onLogout ? (
              <button type="button" onClick={onLogout} className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-white/8" aria-label="خروج از پلتفرم" title="خروج">
                <LogOut className="size-4" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  );
}
