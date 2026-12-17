"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { Check, FlaskConical, LoaderCircle, ScrollText, TicketPercent, X } from "lucide-react";
import { checkDiscountAction, purchaseAction, type DiscountCheck } from "@/server/actions/trader";
import { discountFor } from "@/lib/discount";
import { cn } from "@/lib/cn";
import { faNum, money, sizeLabel } from "@/lib/format";
import { ruleRows } from "@/lib/rules";
import type { RuleItem } from "@/lib/site-rules";
import { RuleList } from "@/components/rules/rule-list";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { PublicPlan } from "@/lib/public-plan";
import { ActionForm } from "@/components/ui/action-form";
import { targetRuleRows, usdText, type TargetSize } from "@/lib/target";

export function PurchaseForm({
  plans,
  initialPlanId,
  paymentMethods,
  termsVersion,
  rules,
  tomanPerUsd,
  targets,
  blocked = {},
}: {
  plans: PublicPlan[];
  initialPlanId?: string;
  paymentMethods: { id: string; label: string; kind: "demo" | "paystar" | "tetraminator" | "nowpayments" | "variza" }[];
  termsVersion: string;
  rules: RuleItem[];
  tomanPerUsd: number | null;
  targets?: Record<string, TargetSize>;
  blocked?: Record<string, string>;
}) {
  const [state, action] = useActionState(purchaseAction, {});
  const [planId, setPlanId] = useState(
    plans.find((p) => p.id === initialPlanId)?.id ?? plans.find((p) => p.isPopular)?.id ?? plans[0]?.id,
  );
  const [accepted, setAccepted] = useState(false);
  const [methodId, setMethodId] = useState(paymentMethods[0]?.id ?? "");
  const method = paymentMethods.find((m) => m.id === methodId);
  const [discount, setDiscount] = useState<Extract<DiscountCheck, { ok: true }> | null>(null);
  const plan = plans.find((p) => p.id === planId) ?? plans.find((p) => p.isPopular) ?? plans[0];
  if (!plan) return <p className="card p-6 text-sm text-ink-2">فعلاً چالشی برای خرید فعال نیست.</p>;
  const fits = !discount || !discount.planIds || discount.planIds.includes(plan.id);
  const off = discount && fits ? discountFor(discount, plan.priceCents) : 0;
  const target = targets?.[plan.id];
  const why = blocked[plan.id];
  const firstAccount = target ? "حساب مرحله چالش" : "حساب فاز ۱";

  return (
    <ActionForm action={action} className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="grid gap-6">
        <fieldset className="card p-5">
          <legend className="sr-only">سایز حساب</legend>
          <h2 className="mb-4 flex items-center gap-2 font-semibold">
            <span className="gem flex size-7 items-center justify-center rounded-lg text-xs">۱</span>
            {targets ? "جایزه را انتخاب کنید" : "سایز حساب را انتخاب کنید"}
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {plans.map((p) => {
              const active = p.id === plan.id;
              return (
                <label
                  key={p.id}
                  className={cn(
                    "relative flex cursor-pointer flex-col gap-0.5 rounded-2xl p-3 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand",
                    active
                      ? "bg-gradient-to-b from-[#4ff0a0] to-[#14995a] text-[#03140b] shadow-[0_1px_0_rgb(255_255_255/0.5)_inset,0_14px_30px_-12px_rgb(20_153_90/0.7)]"
                      : "bg-surface/70 ring-1 ring-line hover:-translate-y-0.5 hover:ring-brand",
                  )}
                >
                  <input
                    type="radio"
                    name="planId"
                    value={p.id}
                    checked={active}
                    onChange={() => setPlanId(p.id)}
                    className="sr-only"
                  />
                  {targets?.[p.id] ? (
                    <>
                      <span className={cn("text-[0.7rem]", active ? "text-[#03140b]/75" : "text-muted")}>{targets[p.id].once ? "آشنایی، جایزه" : "جایزه"}</span>
                      <span className="font-display text-lg" dir="ltr">
                        {usdText(targets[p.id].prizeCents)}
                      </span>
                    </>
                  ) : (
                    <span className="font-display text-lg">{sizeLabel(p.accountSize)}</span>
                  )}
                  <span className={cn("text-sm", active ? "text-[#03140b]/75" : "text-ink-2")}>{money(p.priceCents)}</span>
                  {active ? (
                    <span className="absolute top-2 left-2 flex size-5 items-center justify-center rounded-full bg-stage text-mint">
                      <Check className="size-3.5" aria-hidden />
                    </span>
                  ) : null}
                </label>
              );
            })}
          </div>
        </fieldset>

        <section className="card overflow-hidden" aria-labelledby="rules-title">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
            <h2 id="rules-title" className="flex items-center gap-2 font-semibold">
              <span className="gem flex size-7 items-center justify-center rounded-lg text-xs">۲</span>
              قوانین {plan.name}
            </h2>
            <Link href={target ? "/terms#target-rules" : "/terms#challenge-rules"} target="_blank" className="inline-flex items-center gap-1 text-sm text-brand hover:underline">
              <ScrollText className="size-4" aria-hidden />
              متن کامل قوانین
            </Link>
          </div>
          <dl className="grid divide-y divide-line/70 sm:grid-cols-2 sm:divide-y-0">
            {(target ? targetRuleRows(target) : ruleRows(plan, plan.risk)).map((r) => (
              <div key={r.label} className="flex items-baseline justify-between gap-4 border-line px-5 py-3 sm:border-b sm:odd:border-e">
                <div className="min-w-0">
                  <dt className="text-sm text-ink-2">{r.label}</dt>
                  <dd className="text-xs text-muted">{r.detail}</dd>
                </div>
                <dd className="shrink-0 font-display text-lg text-brand">{r.value}</dd>
              </div>
            ))}
          </dl>
          <div className="border-t border-line/70 bg-surface-2/30 px-5 py-4">
            <h3 className="mb-2 text-sm font-semibold">{target ? "قوانین چالش هدف" : "قوانین چالش دو فازی"}</h3>
            <RuleList items={rules} variant="compact" className="max-h-72 overflow-y-auto pe-2" />
          </div>
          <label
            htmlFor="acceptTerms"
            className={cn(
              "flex cursor-pointer items-start gap-3 border-t px-5 py-4 transition",
              accepted ? "border-brand/40 bg-brand-soft" : "border-line",
            )}
          >
            <input
              id="acceptTerms"
              name="acceptTerms"
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              className="mt-1 size-5 shrink-0 accent-[var(--brand)]"
              required
            />
            <input type="hidden" name="termsVersion" value={termsVersion} />
            <span className="text-sm leading-7">
              <span className="font-semibold">قوانین و شرایط چالش را خواندم و می‌پذیرم.</span>{" "}
              <span className="text-ink-2">
                {target
                  ? "می‌دانم عبور از حد ضرر ثابت یا پایان مهلت ۹۰ روزه باعث ناموفق شدن مرحله می‌شود، جایزه یک بار و پس از احراز هویت پرداخت می‌شود و هزینه چالش بابت خدمات ارزیابی است."
                  : "می‌دانم عبور از حد ضرر روزانه یا کلی باعث ناموفق شدن حساب می‌شود و هزینه چالش بابت خدمات ارزیابی است."}{" "}
                (نسخه <span dir="ltr" className="inline-block">{termsVersion}</span>)
              </span>
            </span>
          </label>
        </section>
      </div>

      <aside className="sticky top-20 isolate grid gap-5 overflow-hidden rounded-[1.5rem] bg-stage p-5 text-on-evergreen shadow-[0_30px_60px_-34px_rgb(4_18_11/0.9)] lg:top-6">
        <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-20 -z-10 size-80 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.35),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute -top-16 -right-10 -z-10 size-52 rounded-full bg-[radial-gradient(closest-side,rgb(255_201_40/0.12),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-[1.5rem] ring-1 ring-white/10 ring-inset" />
        <h2 className="flex items-center gap-2 font-semibold">
          <span className="gem flex size-7 items-center justify-center rounded-lg text-xs">۳</span>
          پرداخت
        </h2>
        <dl className="grid gap-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-on-evergreen-muted">چالش</dt>
            <dd className="font-semibold">{plan.name}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-on-evergreen-muted">پلتفرم</dt>
            <dd>{plan.platform}</dd>
          </div>
          {target ? (
            <>
              <div className="flex justify-between">
                <dt className="text-on-evergreen-muted">بالانس اسمی</dt>
                <dd dir="ltr">{usdText(target.balance * 100)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-on-evergreen-muted">جایزه (دو بار رسیدن به هدف)</dt>
                <dd dir="ltr" className="font-semibold text-[#ffd15a]">
                  {usdText(target.prizeCents)}
                </dd>
              </div>
            </>
          ) : (
            <div className="flex justify-between">
              <dt className="text-on-evergreen-muted">سهم سود در حساب واقعی</dt>
              <dd>{faNum(plan.profitSplit)}٪</dd>
            </div>
          )}
          {off ? (
            <div className="flex justify-between">
              <dt className="text-on-evergreen-muted">
                تخفیف <span className="ltr font-mono text-xs">{discount?.code}</span>
              </dt>
              <dd className="text-mint">−{money(off)}</dd>
            </div>
          ) : null}
          <div className="mt-2 flex items-baseline justify-between border-t border-white/10 pt-3">
            <dt className="font-semibold">مبلغ قابل پرداخت</dt>
            <dd className="flex items-baseline gap-2">
              {off ? <s className="text-sm text-on-evergreen-muted">{money(plan.priceCents)}</s> : null}
              <span className="text-glass-gradient font-display text-3xl">{money(plan.priceCents - off)}</span>
            </dd>
          </div>
        </dl>
        <DiscountField planId={plan.id} applied={discount} fits={fits} onApply={setDiscount} onRemove={() => setDiscount(null)} />
        <input type="hidden" name="discountCode" value={fits ? (discount?.code ?? "") : ""} />
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-semibold">روش پرداخت</legend>
          {paymentMethods.map((m) => (
            <label
              key={m.id}
              className="flex cursor-pointer items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5 text-sm ring-1 ring-white/10 transition has-[:checked]:bg-mint/10 has-[:checked]:ring-mint/50"
            >
              <input
                type="radio"
                name="paymentMethod"
                value={m.id}
                checked={methodId === m.id}
                onChange={() => setMethodId(m.id)}
                className="accent-[var(--mint)]"
              />
              <span className="flex-1">{m.label}</span>
              {m.kind === "demo" ? <span className="rounded-full bg-white/10 px-2 py-0.5 text-[0.65rem] text-on-evergreen-muted">آزمایشی</span> : null}
            </label>
          ))}
          {paymentMethods.length === 0 ? <p className="text-sm text-[#f58a80]">فعلاً هیچ روش پرداختی فعال نیست؛ با پشتیبانی تماس بگیرید.</p> : null}
        </fieldset>
        {(method?.kind === "paystar" || method?.kind === "tetraminator") && tomanPerUsd ? (
          <p className="rounded-xl bg-white/[0.06] px-3 py-2 text-xs leading-6 text-on-evergreen-muted ring-1 ring-white/10">
            مبلغ پرداخت در درگاه: <span className="font-semibold text-on-evergreen">{faNum(Math.round(((plan.priceCents - off) * tomanPerUsd) / 100))} تومان</span>
            <br />
            (هر دلار {faNum(tomanPerUsd)} تومان).{" "}
            {method.kind === "paystar"
              ? `بعد از پرداخت به همین سایت برمی‌گردید و ${firstAccount} ساخته می‌شود.`
              : `به درگاه پرداخت ریالی می‌روید (مهلت پرداخت ۶۰ دقیقه)؛ بعد از پرداخت، تأیید خودکار انجام و ${firstAccount} در داشبورد ساخته می‌شود.`}
          </p>
        ) : null}
        {method?.kind === "nowpayments" ? (
          <p className="rounded-xl bg-white/[0.06] px-3 py-2 text-xs leading-6 text-on-evergreen-muted ring-1 ring-white/10">
            مبلغ پرداخت: <span className="font-semibold text-on-evergreen">{money(plan.priceCents - off)}</span> (به دلار، بدون نیاز به نرخ تومان)
            <br />
            به صفحه پرداخت می‌روید و ارز دلخواه را انتخاب می‌کنید. دقیقاً همان مبلغ نمایش‌داده‌شده را بفرستید و کارمزد برداشت صرافی یا کیف پول را جدا حساب کنید. بعد از تأیید شبکه، {firstAccount} در داشبورد ساخته می‌شود.
          </p>
        ) : null}
        {method?.kind === "demo" ? (
          <p className="flex items-start gap-2 rounded-xl bg-white/[0.06] px-3 py-2 text-xs leading-6 text-on-evergreen-muted ring-1 ring-white/10">
            <FlaskConical className="mt-0.5 size-4 shrink-0 text-mint" aria-hidden />
            پرداخت آزمایشی است؛ بدون کسر وجه تأیید می‌شود.
          </p>
        ) : null}
        <FormAlert error={why ?? state.error} />
        <SubmitButton
          size="lg"
          variant="mint"
          className="btn-glow"
          disabled={!accepted || !method || Boolean(why)}
          pendingText={method?.kind === "paystar" || method?.kind === "tetraminator" || method?.kind === "nowpayments" || method?.kind === "variza" ? "در حال انتقال به درگاه…" : "در حال پرداخت…"}
        >
          {method?.kind === "variza" ? "پرداخت کارت به کارت" : method?.kind === "paystar" || method?.kind === "tetraminator" ? "پرداخت با درگاه ریالی" : method?.kind === "nowpayments" ? "پرداخت با ارز دیجیتال" : "پرداخت و خرید چالش"}
        </SubmitButton>
        {!accepted ? <p className="-mt-2 text-center text-xs text-on-evergreen-muted">برای ادامه، پذیرش قوانین را تیک بزنید.</p> : null}
      </aside>
    </ActionForm>
  );
}

function DiscountField({
  planId,
  applied,
  fits,
  onApply,
  onRemove,
}: {
  planId: string;
  applied: Extract<DiscountCheck, { ok: true }> | null;
  fits: boolean;
  onApply: (d: Extract<DiscountCheck, { ok: true }>) => void;
  onRemove: () => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (applied) {
    return (
      <div
        className={cn(
          "flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm ring-1",
          fits ? "bg-mint/10 ring-mint/40" : "bg-[#e5ad45]/10 ring-[#e5ad45]/40",
        )}
      >
        <span className="grid gap-0.5">
          <span className="flex items-center gap-2">
            <TicketPercent className={cn("size-4", fits ? "text-mint" : "text-[#e5ad45]")} aria-hidden />
            کد <span className="ltr font-mono font-semibold">{applied.code}</span> · {applied.label} تخفیف
          </span>
          {applied.planIds ? (
            <span className={cn("text-xs leading-5", fits ? "text-on-evergreen-muted" : "text-[#e5ad45]")}>
              {fits ? `برای ${applied.scope}` : `این کد فقط برای ${applied.scope} است؛ روی این سایز اعمال نمی‌شود.`}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex size-7 items-center justify-center rounded-lg text-on-evergreen-muted hover:bg-white/10 hover:text-on-evergreen"
          aria-label="حذف کد تخفیف"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    );
  }

  const apply = () => {
    if (!text.trim()) return;
    start(async () => {
      const r = await checkDiscountAction(text, planId);
      if (r.ok) {
        setError(null);
        onApply(r);
      } else setError(r.error);
    });
  };
  return (
    <div className="grid gap-1.5">
      <label htmlFor="discount-code" className="text-sm font-semibold">
        کد تخفیف
      </label>
      <div className="flex gap-2">
        <input
          id="discount-code"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
          dir="ltr"
          autoComplete="off"
          placeholder="CODE"
          aria-invalid={Boolean(error)}
          className="min-w-0 flex-1 rounded-xl bg-white/[0.06] px-3 py-2 font-mono text-sm uppercase text-on-evergreen ring-1 ring-white/12 outline-none placeholder:text-on-evergreen-muted/60 focus:ring-mint/60"
        />
        <button
          type="button"
          onClick={apply}
          disabled={!text.trim() || pending}
          className="glass-dark inline-flex min-w-16 items-center justify-center rounded-xl px-3 text-sm font-semibold hover:bg-white/10 disabled:opacity-50"
        >
          {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : "اعمال"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-xs leading-6 text-[#f58a80]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
