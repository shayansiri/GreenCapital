import { Check, Crown, Gift, Medal, Minus, Trophy, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { faNum, money, pct } from "@/lib/format";
import {
  checkCriteria,
  CRITERIA_KEYS,
  criteriaRows,
  CRITERION_LABEL,
  ordinalFa,
  splitPool,
  type Award,
  type Criteria,
  type Metrics,
  type Pools,
  type TournamentRules,
} from "@/lib/tournament";
import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/lib/labels";

export function PrizeBoard({ pools, rules, awards, estimate }: { pools: Pools; rules: TournamentRules; awards?: Award[]; estimate?: boolean }) {
  const shares = splitPool(pools.secondaryCents, rules.secondarySplits);
  const won = (rank: number) => awards?.find((a) => a.rank === rank);
  const jackpot = won(1);
  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
      <div className="relative overflow-hidden rounded-2xl bg-evergreen p-6 text-on-evergreen">
        <div aria-hidden className="pointer-events-none absolute -top-16 -left-16 size-56 rounded-full bg-gold/25 blur-3xl" />
        <div className="relative">
          <div className="flex items-center gap-2 text-sm text-on-evergreen-muted">
            <Crown className="size-4 text-gold" aria-hidden />
            جک‌پات · رتبه اول
          </div>
          <div className="mt-3 font-display text-4xl text-gold sm:text-5xl" dir="ltr">
            ${faNum(pools.jackpotCents / 100)}
          </div>
          <p className="mt-3 max-w-md text-sm leading-7 text-on-evergreen-muted">
            {jackpot
              ? jackpot.prizeCents > 0
                ? "برنده شد."
                : "رتبه اول شروط جک‌پات را نداشت؛ کل مبلغ به دوره بعد منتقل شد."
              : "فقط اگر نفر اول همه شروط فوق‌سخت‌گیرانه جک‌پات را داشته باشد پرداخت می‌شود؛ وگرنه به دوره بعد منتقل و بزرگ‌تر می‌شود."}
          </p>
          {estimate ? <p className="mt-2 text-xs text-on-evergreen-muted">با هر ثبت‌نام بیشتر می‌شود.</p> : null}
        </div>
      </div>
      <div className="card p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold">
            <Medal className="size-4 text-brand" aria-hidden />
            جوایز رتبه‌های بعدی
          </h3>
          <span className="num text-sm text-muted">استخر جانبی {money(pools.secondaryCents)}</span>
        </div>
        <ul className="mt-4 grid gap-2">
          {shares.map((cents, i) => {
            const rank = i + 2;
            const w = won(rank);
            const perk = rules.perks[i]?.trim();
            return (
              <li key={rank} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-surface-2/60 px-3 py-2.5 ring-1 ring-line">
                <span className="w-16 text-sm font-semibold">نفر {ordinalFa(rank)}</span>
                <span className="num text-xs text-muted">{pct(rules.secondarySplits[i], 1)}</span>
                <span className="num ms-auto font-display text-lg">{money(w ? w.prizeCents : cents)}</span>
                {perk ? (
                  <span className="flex w-full items-center gap-1.5 text-xs text-ink-2">
                    <Gift className="size-3.5 text-gold" aria-hidden />+ {perk}
                  </span>
                ) : null}
                {w && !w.qualified && w.entryId ? <span className="w-full text-xs text-warn">شروط را نداشت؛ سهم {rules.unqualifiedPolicy === "next_rank" ? "به رتبه بعد" : "به دوره بعد"} رفت.</span> : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export function CriteriaCompare({ jackpot, secondary }: { jackpot: Criteria; secondary: Criteria }) {
  const keys = CRITERIA_KEYS;
  const jp = new Map(criteriaRows(jackpot).map((r) => [r.label, r.value]));
  const sc = new Map(criteriaRows(secondary).map((r) => [r.label, r.value]));
  return (
    <div className="card overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>شرط</th>
            <th>
              <span className="inline-flex items-center gap-1.5">
                <Crown className="size-3.5 text-gold" aria-hidden />
                جک‌پات (رتبه اول)
              </span>
            </th>
            <th>
              <span className="inline-flex items-center gap-1.5">
                <Medal className="size-3.5 text-brand" aria-hidden />
                رتبه‌های بعدی
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => {
            const label = CRITERION_LABEL[k];
            if (!jp.has(label) && !sc.has(label)) return null;
            return (
              <tr key={k}>
                <td className="font-medium">{label}</td>
                <td className="num">{jp.get(label) ?? <Off />}</td>
                <td className="num">{sc.get(label) ?? <Off />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Off() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted">
      <Minus className="size-3.5" aria-hidden />
      غیرفعال
    </span>
  );
}

export type BoardRow = {
  entryId: string;
  name: string;
  rank: number | null;
  status: "pending" | "active" | "disqualified";
  metrics: Metrics;
  jackpotOk: boolean;
  secondaryOk: boolean;
  lost?: boolean;
  attempt?: number;
  mine?: boolean;
  showFlag?: boolean;
};

const pf = (n: number) => (n === Infinity ? "∞" : faNum(n, 2));

export function Leaderboard({
  rows,
  splits,
  awards,
  extra,
  extraHead,
  compact,
}: {
  rows: BoardRow[];
  splits: number;
  awards?: Award[];
  extra?: (r: BoardRow) => React.ReactNode;
  extraHead?: string;
  compact?: boolean;
}) {
  if (!rows.length) return <div className="card p-8 text-center text-sm text-muted">هنوز کسی در این تورنومنت ثبت‌نام نکرده است.</div>;
  return (
    <div className="card overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th className="w-12">رتبه</th>
            <th>معامله‌گر</th>
            <th>سود خالص</th>
            <th>معاملات</th>
            {!compact ? <th>پرافیت فاکتور</th> : null}
            {!compact ? <th>روز</th> : null}
            <th>دراودان کل / روزانه / تریلینگ</th>
            {!compact ? <th>ریسک هر معامله</th> : null}
            <th>احراز شرایط</th>
            {awards ? <th>جایزه</th> : null}
            {extra ? <th>{extraHead}</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const prize = awards?.filter((a) => a.entryId === r.entryId);
            const cents = prize?.reduce((a, w) => a + w.prizeCents, 0) ?? 0;
            const perk = prize?.map((w) => w.perk).filter(Boolean).join("، ");
            const inPrizes = r.rank !== null && r.rank <= splits + 1;
            return (
              <tr key={r.entryId} className={cn(r.mine && "bg-brand-soft/50", (r.status === "disqualified" || r.lost) && "opacity-60")}>
                <td>
                  {r.rank === null ? (
                    <span className="text-muted">—</span>
                  ) : (
                    <span
                      className={cn(
                        "num inline-flex size-7 items-center justify-center rounded-full text-xs font-bold",
                        r.rank === 1 ? "bg-gold-soft text-gold" : inPrizes ? "bg-brand-soft text-brand" : "bg-surface-2 text-ink-2",
                      )}
                    >
                      {r.rank === 1 ? <Trophy className="size-3.5" aria-label="اول" /> : faNum(r.rank)}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap font-medium">
                  {r.name}
                  {r.mine ? <span className="ms-1.5 text-xs text-brand">(شما)</span> : null}
                  {r.status === "disqualified" ? <span className="block text-xs text-bad">رد صلاحیت</span> : null}
                  {r.status !== "disqualified" && r.lost ? <span className="block text-xs text-bad">حساب از دست رفته</span> : null}
                  {(r.attempt ?? 1) > 1 ? <span className="block text-xs text-muted">تلاش {faNum(r.attempt!)}</span> : null}
                </td>
                <td className={cn("num whitespace-nowrap font-semibold", r.metrics.profitPct > 0 ? "text-good" : r.metrics.profitPct < 0 ? "text-bad" : "")} dir="ltr">
                  {r.metrics.profitPct >= 0 ? "+" : ""}
                  {faNum(r.metrics.profitPct, 2)}٪
                </td>
                <td className="num">{faNum(r.metrics.trades)}</td>
                {!compact ? <td className="num">{pf(r.metrics.profitFactor)}</td> : null}
                {!compact ? <td className="num">{faNum(r.metrics.tradingDays)}</td> : null}
                <td className="num whitespace-nowrap text-xs">
                  {pct(r.metrics.maxDrawdownPct, 2)} / {pct(r.metrics.maxDailyDrawdownPct, 2)} / {pct(r.metrics.maxTrailingDrawdownPct, 2)}
                </td>
                {!compact ? <td className="num text-xs">{pct(r.metrics.maxRiskPct, 2)}</td> : null}
                <td>
                  <div className="flex flex-wrap gap-1">
                    {r.rank === 1 ? <QualBadge ok={r.jackpotOk} label="جک‌پات" /> : null}
                    {r.rank !== null && r.rank > 1 ? <QualBadge ok={r.secondaryOk} label="جایزه" /> : null}
                    {r.showFlag && r.metrics.flagged ? <Badge tone="bad">هشدار تقلب</Badge> : null}
                  </div>
                </td>
                {awards ? (
                  <td className="num whitespace-nowrap">
                    {cents > 0 ? <span className="font-semibold text-good">{money(cents)}</span> : <span className="text-muted">—</span>}
                    {perk ? <span className="block text-xs text-ink-2">{perk}</span> : null}
                  </td>
                ) : null}
                {extra ? <td>{extra(r)}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function QualBadge({ ok, label }: { ok: boolean; label: string }) {
  const tone: Tone = ok ? "good" : "neutral";
  return (
    <Badge tone={tone}>
      {label} {ok ? "✓" : "✗"}
    </Badge>
  );
}

export function Checklist({ title, metrics, criteria, icon }: { title: string; metrics: Metrics; criteria: Criteria; icon?: React.ReactNode }) {
  const checks = checkCriteria(metrics, criteria);
  const done = checks.filter((c) => c.ok).length;
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          {icon}
          {title}
        </h3>
        <Badge tone={done === checks.length ? "good" : "warn"}>
          {faNum(done)} از {faNum(checks.length)}
        </Badge>
      </div>
      <ul className="mt-4 grid gap-2 text-sm">
        {checks.map((c) => (
          <li key={c.key} className="flex items-center gap-2">
            <span className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-full", c.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad")}>
              {c.ok ? <Check className="size-3" aria-label="دارد" /> : <X className="size-3" aria-label="ندارد" />}
            </span>
            <span className="min-w-0 flex-1">{c.label}</span>
            <span className="num whitespace-nowrap text-xs text-muted">
              {c.actual} <span className="text-line-strong">/</span> {c.required}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
