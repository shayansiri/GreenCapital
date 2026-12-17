import Link from "next/link";
import { ArrowLeft, BadgeCheck, CandlestickChart, Check, Clock3, Hourglass, Lock, Plus, ShieldCheck, X } from "lucide-react";
import type { AccountWithPlan, Challenge } from "@/server/services/accounts";
import { revealPassword } from "@/server/services/accounts";
import type { KycStatus, Phase } from "@/server/db/schema";
import { cn } from "@/lib/cn";
import { faDate, faDateTime, faNum, money, pct, sizeLabel, faId } from "@/lib/format";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, PHASE_CAPTION, PHASE_LABEL } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { LinkPending } from "@/components/ui/link-pending";
import { CopyField } from "@/components/ui/copy-field";
import { Meter, lossTone } from "@/components/ui/meter";
import { Float, ThemeArt } from "@/components/ui/art";
import targetLight from "@/assets/landing/target-light.webp";
import targetDark from "@/assets/landing/target-dark.webp";
import shieldLight from "@/assets/landing/shield-light.webp";
import shieldDark from "@/assets/landing/shield-dark.webp";
import trophyLight from "@/assets/landing/trophy-light.webp";
import trophyDark from "@/assets/landing/trophy-dark.webp";

const PHASES: Phase[] = ["phase1", "phase2", "funded"];

const PHASE_ART = {
  phase1: [targetLight, targetDark],
  phase2: [shieldLight, shieldDark],
  funded: [trophyLight, trophyDark],
  demo: [targetLight, targetDark],
  tournament: [trophyLight, trophyDark],
  target1: [targetLight, targetDark],
  target2: [trophyLight, trophyDark],
} as const;

type OpenTicket = { id: string; number: number; accountId: string | null; type: string };

export function ChainStepper({ accounts }: { accounts: AccountWithPlan[] }) {
  const failedAt = accounts.findIndex((a) => a.status === "failed");
  return (
    <ol className="grid grid-cols-3 gap-2">
      {PHASES.map((phase, i) => {
        const a = [...accounts].reverse().find((x) => x.phase === phase);
        const blocked = !a && failedAt !== -1 && failedAt < i;
        let state: "done" | "current" | "failed" | "locked" | "waiting" = "locked";
        if (a?.status === "passed" || a?.status === "closed") state = "done";
        else if (a?.status === "active") state = "current";
        else if (a?.status === "failed") state = "failed";
        else if (a?.status === "awaiting_credentials") state = "waiting";
        const Icon = { done: Check, current: Clock3, failed: X, locked: Lock, waiting: Hourglass }[state];
        const isFunded = phase === "funded";
        return (
          <li key={phase} className="relative min-w-0">
            {i > 0 ? (
              <span
                aria-hidden
                className={cn(
                  "absolute top-[1.125rem] h-1 -translate-y-1/2 rounded-full",
                  accounts.find((x) => x.phase === PHASES[i - 1])?.status === "passed"
                    ? "bg-gradient-to-l from-[#14995a] to-[#4ff0a0] shadow-[0_0_10px_rgb(79_240_160/0.5)]"
                    : "bg-line",
                )}
                style={{ right: "calc(-50% + 1.5rem)", left: "calc(50% + 1.5rem)" }}
              />
            ) : null}
            <div className="relative flex flex-col items-center gap-1.5 text-center">
              <span
                className={cn(
                  "relative z-10 flex size-9 items-center justify-center rounded-full",
                  state === "done" && "gem",
                  state === "current" &&
                    (isFunded
                      ? "gem-gold ring-4 ring-gold/20"
                      : "bg-surface text-brand ring-2 ring-brand shadow-[0_0_0_6px_color-mix(in_oklab,var(--brand)_14%,transparent),0_0_22px_-4px_rgb(79_240_160/0.7)]"),
                  state === "waiting" && "gem-warn",
                  state === "failed" && "gem-bad",
                  state === "locked" && "bg-surface-2 text-muted ring-1 ring-line",
                )}
              >
                <Icon className="size-4" aria-hidden />
              </span>
              <span className={cn("text-xs font-semibold", state === "locked" ? "text-muted" : "text-ink")}>{PHASE_LABEL[phase]}</span>
              {a?.login ? (
                <span className="ltr max-w-full truncate font-mono text-[0.7rem] text-muted">#{a.login}</span>
              ) : (
                <span className="text-[0.7rem] text-muted">{blocked ? "—" : a ? "در انتظار" : "قفل"}</span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ProgressMeters({ account }: { account: AccountWithPlan }) {
  const startCents = account.startingBalance * 100;
  const balanceCents = account.balanceCents ?? startCents;
  const equityCents = account.equityCents ?? balanceCents;
  const profitPct = ((balanceCents - startCents) / startCents) * 100;
  const lossPct = Math.max(0, ((startCents - equityCents) / startCents) * 100);
  const lossFraction = lossPct / account.maxTotalLoss;
  const updated = account.equityUpdatedAt ? `اکوییتی ${money(equityCents)} · ${faDateTime(account.equityUpdatedAt)}` : `اکوییتی ${money(equityCents)}`;

  if (account.phase === "funded") {
    const profitCents = Math.max(0, balanceCents - startCents);
    const share = Math.floor((profitCents * account.profitSplit) / 100);
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="relative isolate overflow-hidden rounded-2xl bg-gold-soft/50 p-4 ring-1 ring-gold/40">
          <div aria-hidden className="pointer-events-none absolute -top-10 -left-10 -z-10 size-32 rounded-full bg-[radial-gradient(closest-side,rgb(255_201_40/0.3),transparent)]" />
          <div className="text-xs text-ink-2">سهم شما از سود بسته‌شده ({faNum(account.profitSplit)}٪)</div>
          <div className="mt-1 font-display text-3xl text-gold">{money(share)}</div>
          <div className="mt-1 text-xs text-muted">سود حساب: {money(profitCents)} · بالانس {money(balanceCents)}</div>
        </div>
        <Meter
          label={`حد ضرر کلی (${pct(account.maxTotalLoss, 0)})`}
          valueText={`${pct(lossPct)} مصرف‌شده`}
          fraction={lossFraction}
          tone={lossTone(lossFraction)}
          caption={updated}
        />
      </div>
    );
  }

  const target = account.phase === "phase1" ? account.phase1Target : account.phase2Target;
  const progress = Math.max(0, profitPct) / target;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Meter
        label={`پیشرفت تا هدف ${pct(target, 0)}`}
        valueText={`${profitPct >= 0 ? "" : "−"}${pct(Math.abs(profitPct))}`}
        fraction={progress}
        caption={`بالانس: ${money(balanceCents)} · حداقل ${faNum(account.minTradingDays)} روز معاملاتی`}
      />
      <Meter
        label={`حد ضرر کلی (${pct(account.maxTotalLoss, 0)})`}
        valueText={`${pct(lossPct)} از ${pct(account.maxTotalLoss, 0)}`}
        fraction={lossFraction}
        tone={lossTone(lossFraction)}
        caption={updated}
      />
    </div>
  );
}

function CurrentAccount({
  account,
  previous,
  kyc,
  openTicket,
  blockedReason,
}: {
  account: AccountWithPlan;
  previous?: AccountWithPlan;
  kyc: KycStatus;
  openTicket?: OpenTicket;
  blockedReason?: string;
}) {
  if (account.status === "awaiting_credentials") {
    const needsKyc = account.phase === "funded" && kyc !== "verified";
    return (
      <div className="flex flex-wrap items-start gap-4 rounded-2xl border border-dashed border-warn/50 bg-warn-soft/40 p-4">
        <span className="gem-warn flex size-10 shrink-0 items-center justify-center rounded-xl">
          {needsKyc ? <ShieldCheck className="size-5" aria-hidden /> : <Hourglass className="size-5" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">
            {needsKyc ? "برای صدور حساب واقعی، احراز هویت لازم است" : `${PHASE_LABEL[account.phase]} در انتظار تخصیص اطلاعات ورود`}
          </div>
          <p className="mt-1 text-sm leading-7 text-ink-2">
            {needsKyc
              ? kyc === "pending"
                ? "مدارک شما در حال بررسی است. پس از تأیید، اطلاعات حساب واقعی همین‌جا نمایش داده می‌شود."
                : "تیکت احراز هویت را با انتخاب حساب پاس‌شده فاز ۲ ثبت کنید و تصویر کارت ملی یا پاسپورت را پیوست کنید."
              : "پشتیبانی نام کاربری، رمز عبور و سرور این حساب را ثبت می‌کند و همین‌جا نمایش داده می‌شود."}
          </p>
          {previous ? (
            <p className="mt-1 text-xs text-muted">
              متصل به {PHASE_LABEL[previous.phase]} <span className="ltr font-mono">#{previous.login}</span> (پاس شده در {faDate(previous.passedAt)})
            </p>
          ) : null}
        </div>
        {needsKyc && kyc !== "pending" && previous ? (
          <Link href={`/dashboard/tickets/new?type=kyc&account=${previous.id}`} className={buttonClass("primary", "sm")}>
            <LinkPending><BadgeCheck className="size-4" aria-hidden /></LinkPending>
            ثبت تیکت احراز هویت
          </Link>
        ) : null}
      </div>
    );
  }

  if (account.status === "failed") {
    return (
      <div className="flex flex-wrap items-start gap-4 rounded-2xl border border-bad/30 bg-bad-soft/50 p-4">
        <span className="gem-bad flex size-10 shrink-0 items-center justify-center rounded-xl">
          <X className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">این چالش ناموفق شد</div>
          <p className="mt-1 text-sm leading-7 text-ink-2">{account.statusNote ?? "یکی از قوانین چالش نقض شده است."}</p>
          <p className="mt-1 text-xs text-muted">تاریخ: {faDate(account.failedAt)}</p>
        </div>
        <Link href="/dashboard/new-challenge" className={buttonClass("secondary", "sm")}>
          <LinkPending><Plus className="size-4" aria-hidden /></LinkPending>
          شروع چالش جدید
        </Link>
      </div>
    );
  }

  const password = revealPassword(account) ?? "—";
  const action =
    account.status === "active"
      ? account.phase === "phase1"
        ? { type: "phase1_passed", label: "اعلام پاس شدن فاز ۱" }
        : account.phase === "phase2"
          ? { type: "phase2_passed", label: "اعلام پاس شدن فاز ۲" }
          : { type: "withdrawal", label: "درخواست برداشت سود" }
      : null;

  return (
    <div className="grid gap-5">
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
        <CopyField label="نام کاربری (شماره حساب)" value={account.login ?? "—"} />
        <CopyField label="رمز عبور پلتفرم" value={password} secret />
        <Link href={`/trade/${account.id}`} className={buttonClass(account.status === "active" ? "primary" : "secondary", "md", "sm:col-span-2 lg:col-span-1")}>
          <LinkPending><CandlestickChart className="size-4" aria-hidden /></LinkPending>
          {account.status === "active" ? "ورود به پلتفرم معاملاتی" : "مشاهده در پلتفرم"}
        </Link>
      </div>
      {account.status === "active" && account.targetReachedAt && account.phase !== "funded" ? (
        <p className="flex items-start gap-2 rounded-2xl bg-good-soft px-3 py-2.5 text-sm leading-7 text-good ring-1 ring-good/25">
          <Check className="mt-1 size-4 shrink-0" aria-hidden />
          هدف سود این فاز با حداقل روزهای معاملاتی رسید. پوزیشن‌ها را ببندید و پاس شدن را با تیکت اعلام کنید.
        </p>
      ) : null}
      {account.status === "active" ? <ProgressMeters account={account} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4">
        <p className="text-xs text-muted">
          اطلاعات ورود در {faDate(account.credentialsAssignedAt)} تخصیص داده شد
          {previous ? (
            <>
              {" "}· متصل به {PHASE_LABEL[previous.phase]} <span className="ltr font-mono">#{previous.login}</span>
            </>
          ) : null}
        </p>
        {openTicket ? (
          <Link href={`/dashboard/tickets/${openTicket.id}`} className={buttonClass("secondary", "sm")}>
            <LinkPending><Clock3 className="size-4 text-warn" aria-hidden /></LinkPending>
            تیکت {faId(openTicket.number)} در حال بررسی
          </Link>
        ) : action && blockedReason ? (
          <p className="max-w-sm text-xs leading-6 text-muted">
            <span className="font-semibold text-ink-2">{action.label}:</span> {blockedReason}.
          </p>
        ) : action ? (
          <Link
            href={`/dashboard/tickets/new?type=${action.type}&account=${account.id}`}
            className={buttonClass(account.phase === "funded" ? "gold" : "primary", "sm")}
          >
            {action.label}
            <LinkPending><ArrowLeft className="size-4" aria-hidden /></LinkPending>
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export function ChallengeCard({
  challenge,
  kyc,
  openTickets,
  orderDate,
  requestBlocks,
}: {
  challenge: Challenge;
  kyc: KycStatus;
  openTickets: OpenTicket[];
  orderDate?: Date | null;
  requestBlocks?: Map<string, string>;
}) {
  const accounts = challenge.accounts;
  const current = accounts[accounts.length - 1];
  const previous = accounts.length > 1 ? accounts[accounts.length - 2] : undefined;
  const openTicket = openTickets.find((t) => t.accountId === current.id);
  const isFunded = current.phase === "funded";
  const headerTone = current.status === "failed" ? "bad" : isFunded && current.status === "active" ? "gold" : ACCOUNT_STATUS_TONE[current.status];

  const art = PHASE_ART[current.phase];
  const failed = current.status === "failed";
  return (
    <div className="relative pt-5">
      <article className={cn("card overflow-hidden", isFunded && current.status === "active" && "ring-1 ring-gold/45")}>
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line/70 bg-surface-2/30 px-5 py-4 pe-28 sm:pe-36">
          <div className="min-w-0">
            <h3 className="font-display text-lg">چالش {sizeLabel(challenge.accountSize)}</h3>
            <p className="text-xs text-muted">
              {orderDate ? `خرید در ${faDate(orderDate)} · ` : ""}
              {PHASE_LABEL[current.phase]} – {PHASE_CAPTION[current.phase]}
            </p>
          </div>
          <Badge tone={headerTone}>
            {PHASE_LABEL[current.phase]}: {ACCOUNT_STATUS_LABEL[current.status]}
          </Badge>
        </header>
        <div className="grid gap-6 p-5">
          <ChainStepper accounts={accounts} />
          <CurrentAccount account={current} previous={previous} kyc={kyc} openTicket={openTicket} blockedReason={requestBlocks?.get(current.id)} />
        </div>
      </article>
      <Float className={cn("absolute top-0 left-4 w-20 sm:left-6 sm:w-24", failed && "opacity-45 grayscale")} duration={8} blend="theme">
        <ThemeArt light={art[0]} dark={art[1]} sizes="96px" />
      </Float>
    </div>
  );
}
