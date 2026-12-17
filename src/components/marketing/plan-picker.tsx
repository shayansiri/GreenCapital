"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/cn";
import { faNum, money, sizeLabel } from "@/lib/format";
import { ruleRows } from "@/lib/rules";
import { buttonClass } from "@/components/ui/button";
import type { PublicPlan } from "@/lib/public-plan";


export function PlanPicker({ plans, isAuthed }: { plans: PublicPlan[]; isAuthed: boolean }) {
  const initial = plans.find((p) => p.isPopular) ?? plans[0];
  const [selectedId, setSelectedId] = useState(initial?.id);
  const plan = plans.find((p) => p.id === selectedId) ?? initial;
  if (!plan) return null;

  const buyPath = `/dashboard/new-challenge?plan=${plan.id}`;
  const href = isAuthed ? buyPath : `/register?next=${encodeURIComponent(buyPath)}`;

  return (
    <div className="grid gap-6">
      <div
        role="radiogroup"
        aria-label="سایز حساب"
        style={{ "--plans": plans.length } as React.CSSProperties}
        className="grid grid-cols-4 gap-x-1.5 gap-y-3.5 sm:[grid-template-columns:repeat(var(--plans),minmax(0,1fr))] sm:gap-2"
      >
        {plans.map((p) => {
          const active = p.id === plan.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`حساب ${sizeLabel(p.accountSize)}`}
              onClick={() => setSelectedId(p.id)}
              className={cn(
                "relative flex min-w-0 flex-col items-center rounded-2xl px-1 py-3 text-center transition lg:items-start lg:px-4 lg:text-start",
                active
                  ? "bg-gradient-to-b from-[#4ff0a0] to-[#14995a] text-[#03140b] shadow-[0_1px_0_rgb(255_255_255/0.5)_inset,0_14px_30px_-12px_rgb(20_153_90/0.7)]"
                  : "glass text-ink hover:-translate-y-0.5",
              )}
            >
              <span className="font-display text-2xl leading-tight sm:text-3xl">{faNum(p.accountSize / 1000)}</span>
              <span className={cn("text-[0.7rem] sm:text-xs", active ? "opacity-80" : "text-muted")}>هزار دلار</span>
              {p.isPopular ? (
                <span
                  className={cn(
                    "absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 text-[0.62rem] font-bold whitespace-nowrap lg:left-3 lg:translate-x-0",
                    active ? "bg-stage text-mint" : "bg-gradient-to-b from-[#ffe58a] to-[#d39a16] text-[#2a1c02]",
                  )}
                >
                  پرطرفدار
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="glass grid overflow-hidden rounded-3xl lg:grid-cols-[1fr_20rem]">
        <dl className="divide-y divide-line/80">
          {ruleRows(plan, plan.risk).map((r) => (
            <div key={r.label} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-0.5 px-5 py-3.5 sm:grid-cols-[11rem_6rem_1fr]">
              <dt className="text-sm font-semibold text-ink">{r.label}</dt>
              <dd className="num text-start font-display text-lg text-brand sm:order-none">{r.value}</dd>
              <dd className="col-span-2 text-xs text-muted sm:col-span-1 sm:text-sm">{r.detail}</dd>
            </div>
          ))}
        </dl>
        <div className="relative isolate flex flex-col justify-between gap-6 overflow-hidden bg-stage p-6 text-on-evergreen">
          <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-20 -z-10 size-80 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.35),transparent)]" />
          <div aria-hidden className="pointer-events-none absolute -top-16 -right-10 -z-10 size-52 rounded-full bg-[radial-gradient(closest-side,rgb(255_201_40/0.12),transparent)]" />
          <div className="relative">
            <div className="text-sm text-on-evergreen-muted">{plan.name}</div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-display text-5xl text-on-evergreen">{faNum(plan.priceCents / 100)}</span>
              <span className="text-on-evergreen-muted">دلار</span>
            </div>
            <p className="mt-2 text-sm leading-7 text-on-evergreen-muted">
              پرداخت یک‌باره. هزینه چالش همراه با اولین برداشت سود از حساب واقعی برمی‌گردد.
            </p>
          </div>
          <div className="relative grid gap-3">
            <Link href={href} className={buttonClass("mint", "lg", "btn-glow w-full")}>
              خرید چالش {sizeLabel(plan.accountSize)}
              <ArrowLeft className="size-4" aria-hidden />
            </Link>
            <p className="text-center text-xs text-on-evergreen-muted">
              سهم شما از سود: {faNum(plan.profitSplit)}٪ · قیمت: {money(plan.priceCents)}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
