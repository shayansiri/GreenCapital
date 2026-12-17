"use client";

import { useActionState, useMemo, useState } from "react";
import { BadgeCheck, CircleCheck, CircleHelp, Flag, Trophy, Wallet } from "lucide-react";
import { createTicketAction } from "@/server/actions/trader";
import type { AccountOption } from "@/server/services/tickets";
import type { KycStatus, TicketType } from "@/server/db/schema";
import { cn } from "@/lib/cn";
import { faNum, money } from "@/lib/format";
import { FIRST_PAYOUT_DAYS, PAYOUT_CYCLE_DAYS } from "@/config/business";
import { withdrawalShare } from "@/lib/payouts";
import { ACCOUNT_STATUS_LABEL, PHASE_LABEL, TICKET_TYPE_LABEL } from "@/lib/labels";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

const TYPES: { type: TicketType; icon: typeof Flag; hint: string }[] = [
  { type: "phase1_passed", icon: Flag, hint: "به هدف سود فاز ۱ رسیده‌اید. حساب فاز ۲ به همین حساب متصل می‌شود." },
  { type: "phase2_passed", icon: Trophy, hint: "فاز ۲ را پاس کرده‌اید و برای دریافت حساب واقعی واجد شرایطید." },
  { type: "kyc", icon: BadgeCheck, hint: "ارسال مدارک هویتی، پیش از صدور حساب واقعی." },
  { type: "withdrawal", icon: Wallet, hint: "برداشت سهم شما از سود حساب واقعی." },
  { type: "target_prize", icon: Trophy, hint: "دریافت جایزه چالش هدف، پس از رسیدن به هدف در مرحله پرداخت." },
  { type: "general", icon: CircleHelp, hint: "سؤال یا مشکلی که به موارد بالا مربوط نیست." },
];

const EMPTY: Record<Exclude<TicketType, "general">, string> = {
  phase1_passed: "حساب فعالی در فاز ۱ ندارید. حساب‌های ناموفق، پاس‌شده یا در انتظار تخصیص در این فهرست نمی‌آیند.",
  phase2_passed: "حساب فعالی در فاز ۲ ندارید. حساب فاز ۲ پس از تأیید پاس شدن فاز ۱ صادر می‌شود.",
  withdrawal: "حساب واقعی فعالی ندارید. برداشت سود فقط از حساب واقعی امکان‌پذیر است.",
  kyc: "احراز هویت پس از پاس شدن فاز ۲ یا مرحله پرداخت چالش هدف انجام می‌شود و هنوز چنین حسابی ندارید.",
  target_prize: "جایزه‌ای برای دریافت ندارید. جایزه پس از رسیدن به هدف در مرحله پرداخت چالش هدف آماده می‌شود.",
};

function optionLabel(o: AccountOption) {
  const parts = [o.login ?? "بدون شماره", PHASE_LABEL[o.phase], o.planName];
  if (o.status !== "active") parts.push(ACCOUNT_STATUS_LABEL[o.status]);
  if (o.passInfo && !o.blockedReason) parts.push("آماده اعلام پاس ✓");
  return parts.join(" · ");
}

export function TicketForm({
  options,
  initialType,
  initialAccount,
  kycStatus,
  payoutMethods,
}: {
  options: Record<TicketType, AccountOption[]>;
  initialType?: TicketType;
  initialAccount?: string;
  kycStatus: KycStatus;
  payoutMethods: { id: string; label: string; addressLabel: string; placeholder: string }[];
}) {
  const [state, action] = useActionState(createTicketAction, {});
  const [type, setType] = useState<TicketType>(initialType ?? "phase1_passed");
  const list = options[type];
  const firstPickable = (t: TicketType) => options[t].find((o) => !o.blockedReason)?.id ?? "";
  const [accountId, setAccountId] = useState<string>(
    initialAccount && options[type].some((o) => o.id === initialAccount && !o.blockedReason) ? initialAccount : firstPickable(type),
  );
  const [payoutMethod, setPayoutMethod] = useState(payoutMethods[0]?.id ?? "");
  const selected = list.find((o) => o.id === accountId);
  const needsAccount = type !== "general";
  const noOptions = needsAccount && list.length === 0;

  const share = useMemo(() => (type === "withdrawal" && selected ? withdrawalShare(selected) : null), [type, selected]);
  const [confirmed, setConfirmed] = useState(false);

  function chooseType(t: TicketType) {
    setType(t);
    setAccountId(t === "general" ? "" : firstPickable(t));
    setConfirmed(false);
  }

  const chosenMethod = payoutMethods.find((m) => m.id === payoutMethod);
  const addressLabel = chosenMethod?.addressLabel ?? "آدرس کیف پول";

  return (
    <ActionForm action={action} className="grid gap-6">
      <fieldset>
        <legend className="mb-3 font-semibold">نوع درخواست</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {TYPES.map(({ type: t, icon: Icon, hint }) => {
            const active = t === type;
            const count = options[t].filter((o) => !o.blockedReason).length;
            return (
              <label
                key={t}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-xl border p-3.5 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand",
                  active ? "border-brand bg-brand-soft shadow-[0_14px_30px_-20px_var(--brand)]" : "border-line bg-surface/70 hover:border-brand",
                )}
              >
                <input type="radio" name="type" value={t} checked={active} onChange={() => chooseType(t)} className="sr-only" />
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", active ? "gem" : "bg-surface-2 text-brand")}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{TICKET_TYPE_LABEL[t]}</span>
                  <span className="mt-0.5 block text-xs leading-6 text-ink-2">{hint}</span>
                  {t !== "general" ? (
                    <span className={cn("mt-1 block text-[0.7rem] font-semibold", count ? "text-brand" : "text-muted")}>
                      {count ? `${faNum(count)} حساب قابل انتخاب` : "حساب قابل انتخابی ندارید"}
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="card grid gap-5 p-5">
        {noOptions ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-surface-2/50 p-4 text-sm leading-7 text-ink-2">
            {type === "kyc" && kycStatus === "verified" ? "احراز هویت شما قبلاً تأیید شده است." : EMPTY[type as Exclude<TicketType, "general">]}
          </div>
        ) : (
          <Field
            label={needsAccount ? "شماره حساب (نام کاربری)" : "حساب مرتبط (اختیاری)"}
            htmlFor="accountId"
            hint={
              type === "phase1_passed" || type === "phase2_passed"
                ? `حساب‌های فعال ${type === "phase1_passed" ? "فاز ۱" : "فاز ۲"} نمایش داده می‌شوند؛ حسابی قابل انتخاب است که به هدف سود و حداقل روزهای معاملاتی رسیده، قوانین را نقض نکرده و پوزیشن بازی ندارد.`
                : type === "withdrawal"
                  ? `حساب‌های واقعی فعال نمایش داده می‌شوند؛ اولین برداشت ${faNum(FIRST_PAYOUT_DAYS)} روز تقویمی پس از اولین معامله در حساب واقعی و بعد از آن هر ${faNum(PAYOUT_CYCLE_DAYS)} روز یک بار، با سود مثبت و بدون پوزیشن باز ممکن است.`
                    : type === "kyc"
                      ? "حساب پاس‌شده فاز ۲، حساب واقعی، یا مرحله پرداخت پاس‌شده چالش هدف که احراز هویت برای آن لازم است."
                      : type === "target_prize"
                        ? "مرحله پرداخت چالش هدف که به هدف رسیده و پاس شده است؛ جایزه هر چالش یک بار پرداخت می‌شود."
                        : undefined
            }
          >
            <select
              id="accountId"
              name="accountId"
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                setConfirmed(false);
              }}
              required={needsAccount}
              className="field"
            >
              <option value="">{needsAccount ? "انتخاب حساب…" : "بدون حساب مشخص"}</option>
              {list.map((o) => (
                <option key={o.id} value={o.id} disabled={Boolean(o.blockedReason)}>
                  {optionLabel(o)}
                  {o.blockedReason ? ` — ${o.blockedReason}` : ""}
                </option>
              ))}
            </select>
          </Field>
        )}
        {selected?.passInfo && !selected.blockedReason ? (
          <p className="-mt-2 flex items-start gap-2 rounded-lg bg-good-soft px-3 py-2 text-sm leading-7 text-good">
            <CircleCheck className="mt-1 size-4 shrink-0" aria-hidden />
            این حساب پاس شده است: {selected.passInfo}.
          </p>
        ) : null}
        {!noOptions && needsAccount && list.every((o) => o.blockedReason) ? (
          <ul className="-mt-2 grid gap-1 rounded-lg bg-warn-soft px-3 py-2 text-sm leading-7 text-warn">
            {list.map((o) => (
              <li key={o.id}>
                <span className="ltr font-mono">#{o.login ?? PHASE_LABEL[o.phase]}</span>: {o.blockedReason}.
              </li>
            ))}
          </ul>
        ) : null}

        {type === "general" ? (
          <Field label="موضوع" htmlFor="subject">
            <input id="subject" name="subject" required minLength={3} maxLength={120} className="field" placeholder="مثلاً سؤال درباره قوانین اخبار" />
          </Field>
        ) : null}

        {(type === "withdrawal" || type === "target_prize") && !noOptions ? (
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {type === "target_prize" && selected?.prizeCents ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold/50 bg-gold-soft/40 p-4 sm:col-span-2">
                <div>
                  <div className="text-sm font-semibold">جایزه چالش هدف</div>
                  <p className="mt-1 text-xs leading-6 text-ink-2">مبلغ ثابت است: همان هدف مرحله پرداخت. پس از بررسی معاملات به کیف پول تتر شما پرداخت می‌شود.</p>
                </div>
                <div className="num text-2xl font-bold text-gold">{money(selected.prizeCents)}</div>
              </div>
            ) : null}
            {type === "withdrawal" && selected ? (
              <div className="grid gap-3 rounded-xl border border-brand/40 bg-brand-soft/40 p-4 sm:col-span-2">
                <div className="text-sm font-semibold">میزان سود شما</div>
                {share && share.shareCents > 0 ? (
                  <>
                    <dl className="grid gap-2 text-sm sm:grid-cols-3">
                      <div className="rounded-lg bg-surface/70 px-3 py-2">
                        <dt className="text-xs text-ink-2">سود حساب</dt>
                        <dd className="num mt-0.5 font-semibold">{money(share.profitCents)}</dd>
                      </div>
                      <div className="rounded-lg bg-surface/70 px-3 py-2">
                        <dt className="text-xs text-ink-2">سهم شما از سود</dt>
                        <dd className="num mt-0.5 font-semibold">{faNum(selected.profitSplit)}٪</dd>
                      </div>
                      <div className="rounded-lg bg-surface px-3 py-2 ring-1 ring-brand/40">
                        <dt className="text-xs text-ink-2">مبلغ قابل برداشت</dt>
                        <dd className="num mt-0.5 text-lg font-bold text-brand">{money(share.shareCents)}</dd>
                      </div>
                    </dl>
                    <p className="text-xs leading-6 text-ink-2">
                      سود حساب = بالانس فعلی ({money(selected.balanceCents!)}) منهای سرمایه اولیه ({money(selected.startingBalance * 100)}). مبلغ نهایی پس از بررسی معاملات توسط مدیریت تأیید می‌شود و همان مبلغ پرداخت و روی گواهی برداشت سود نوشته می‌شود.
                    </p>
                    <input type="hidden" name="confirmedAmount" value={String(share.shareCents / 100)} />
                    <label className="flex cursor-pointer items-start gap-2 text-sm leading-7">
                      <input
                        type="checkbox"
                        name="confirmProfit"
                        checked={confirmed}
                        onChange={(e) => setConfirmed(e.target.checked)}
                        required
                        className="mt-1.5 size-4 shrink-0 accent-[var(--brand)]"
                      />
                      میزان سود خود ({money(share.shareCents)}) را بررسی کردم و درخواست برداشت همین مبلغ را تأیید می‌کنم.
                    </label>
                  </>
                ) : (
                  <p className="text-sm leading-7 text-warn">
                    {share ? "این حساب در حال حاضر سودی برای برداشت ندارد." : "سود این حساب هنوز مشخص نیست؛ از طریق تیکت پشتیبانی عمومی بپرسید."}
                  </p>
                )}
              </div>
            ) : null}
            <Field label="شبکه کیف پول تتر (USDT)" htmlFor="payoutMethod">
              <select id="payoutMethod" name="payoutMethod" value={payoutMethod} onChange={(e) => setPayoutMethod(e.target.value)} className="field">
                {payoutMethods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={addressLabel}
              htmlFor="payoutAddress"
              className="sm:col-span-2"
              hint={`${type === "target_prize" ? "جایزه" : "سود"} فقط به کیف پول تتر پرداخت می‌شود؛ آدرس را از کیف پول کپی کنید و شبکه را درست انتخاب کنید.`}
            >
              <input
                id="payoutAddress"
                name="payoutAddress"
                required
                dir="ltr"
                spellCheck={false}
                className="field text-start font-mono"
                autoComplete="off"
                placeholder={chosenMethod?.placeholder}
              />
            </Field>
          </div>
        ) : null}

        {!noOptions ? (
          <>
            <Field
              label={type === "general" ? "متن پیام" : "توضیحات"}
              htmlFor="body"
              hint={
                type === "phase1_passed" || type === "phase2_passed"
                  ? "اختیاری؛ سود و روزهای معاملاتی حساب همراه درخواست برای پشتیبانی نمایش داده می‌شود."
                  : undefined
              }
            >
              <textarea id="body" name="body" rows={4} required={type === "general"} className="field leading-7" />
            </Field>
            <Field
              label={type === "kyc" ? "تصویر کارت ملی یا پاسپورت" : "پیوست (اختیاری)"}
              htmlFor="files"
              hint="حداکثر ۴ فایل، هر کدام تا ۵ مگابایت. فرمت‌های JPG، PNG، WEBP و PDF."
            >
              <input
                id="files"
                name="files"
                type="file"
                multiple
                required={type === "kyc"}
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="field file:me-3 file:rounded-md file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:text-sm file:font-semibold file:text-brand"
              />
            </Field>
          </>
        ) : null}

        <FormAlert error={state.error} />
        <div className="flex justify-end">
          <SubmitButton
            disabled={noOptions || (needsAccount && !accountId) || (type === "withdrawal" && (!share || share.shareCents <= 0 || !confirmed))}
            pendingText="در حال ثبت…"
          >
            ثبت تیکت
          </SubmitButton>
        </div>
      </div>
    </ActionForm>
  );
}
