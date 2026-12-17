"use client";

import { useActionState, useState } from "react";
import {
  addReferralPartnerAction,
  excludeFromContestAction,
  issueMonthlyPrizesAction,
  removeReferralPartnerAction,
  restoreReferralAction,
  saveReferralSettingsAction,
  voidReferralAction,
} from "@/server/actions/referrals";
import { ActionForm } from "@/components/ui/action-form";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";

type PlanOption = { id: string; label: string };

export function ReferralSettingsForm({ threshold, thresholdPlanId, prizePlanIds, plans }: { threshold: number; thresholdPlanId: string | null; prizePlanIds: (string | null)[]; plans: PlanOption[] }) {
  const [state, action] = useActionState(saveReferralSettingsAction, {});
  const select = (name: string, value: string | null, none: string) => (
    <select name={name} defaultValue={value ?? ""} className="field">
      <option value="">{none}</option>
      {plans.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
    </select>
  );
  return (
    <ActionForm action={action} className="grid gap-4 sm:grid-cols-2">
      <Field label="تعداد دعوت موفق برای جایزه" htmlFor="threshold" hint="هر کاربر فقط یک بار این جایزه را می‌گیرد.">
        <input id="threshold" name="threshold" type="number" min={1} max={100} defaultValue={threshold} className="field" dir="ltr" />
      </Field>
      <Field label="جایزه‌ی این تعداد دعوت" htmlFor="thresholdPlanId">
        {select("thresholdPlanId", thresholdPlanId, "بدون جایزه")}
      </Field>
      <Field label="جایزه‌ی نفر اول ماه" htmlFor="prize1">
        {select("prize1", prizePlanIds[0], "بدون جایزه")}
      </Field>
      <Field label="جایزه‌ی نفر دوم ماه" htmlFor="prize2">
        {select("prize2", prizePlanIds[1], "بدون جایزه")}
      </Field>
      <Field label="جایزه‌ی نفر سوم ماه" htmlFor="prize3">
        {select("prize3", prizePlanIds[2], "بدون جایزه")}
      </Field>
      <div className="flex flex-col justify-end gap-2 sm:col-span-2">
        <FormAlert error={state.error} message={state.message} />
        <SubmitButton size="md" className="w-fit">ذخیره تنظیمات</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function IssuePrizesButton({ period, label }: { period: string; label: string }) {
  const [state, action] = useActionState(issueMonthlyPrizesAction, {});
  return (
    <ActionForm
      action={(fd) => {
        if (!window.confirm(`جوایز ${label} به سه نفر اول صادر شود؟ این کار برگشت ندارد.`)) return;
        action(fd);
      }}
      className="grid gap-2"
    >
      <input type="hidden" name="period" value={period} />
      <SubmitButton size="sm">صدور جوایز {label}</SubmitButton>
      <FormAlert error={state.error} message={state.message} />
    </ActionForm>
  );
}

export function VoidControl({ userId, voided }: { userId: string; voided: boolean }) {
  const [open, setOpen] = useState(false);
  const [vState, voidAction] = useActionState(voidReferralAction, {});
  const [rState, restoreAction] = useActionState(restoreReferralAction, {});
  if (voided) {
    return (
      <ActionForm action={restoreAction} className="grid gap-1">
        <input type="hidden" name="userId" value={userId} />
        <button className="text-xs text-brand hover:underline">حساب شود</button>
        <FormAlert error={rState.error} />
      </ActionForm>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-bad hover:underline">
        حساب نشود
      </button>
    );
  }
  return (
    <ActionForm action={voidAction} className="grid min-w-52 gap-1.5">
      <input type="hidden" name="userId" value={userId} />
      <input name="reason" required autoFocus placeholder="دلیل (برای گزارش)" className="field py-1.5 text-xs" />
      <div className="flex gap-1.5">
        <SubmitButton variant="danger" size="sm">
          ثبت
        </SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="px-2 text-xs text-muted">
          انصراف
        </button>
      </div>
      <FormAlert error={vState.error} />
    </ActionForm>
  );
}

export function AddPartnerForm() {
  const [state, action] = useActionState(addReferralPartnerAction, {});
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="ایمیل یا کد دعوت کاربر" htmlFor="partner-who">
        <input id="partner-who" name="who" required className="field" dir="ltr" placeholder="partner@example.com / F4MGSB" />
      </Field>
      <Field label="توضیح (اختیاری)" htmlFor="partner-note">
        <input id="partner-note" name="note" maxLength={200} className="field" placeholder="مثلاً نام مجموعه همکار" />
      </Field>
      <SubmitButton size="md" className="w-fit">
        خارج کردن از مسابقه
      </SubmitButton>
      <div className="sm:col-span-3">
        <FormAlert error={state.error} message={state.message} />
      </div>
    </ActionForm>
  );
}

export function ExcludeFromContest({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(excludeFromContestAction, {});
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs whitespace-nowrap text-bad hover:underline">
        خارج از مسابقه
      </button>
    );
  }
  return (
    <ActionForm action={action} className="grid min-w-52 gap-1.5">
      <input type="hidden" name="userId" value={userId} />
      <input name="note" autoFocus maxLength={200} placeholder={`توضیح برای ${name} (اختیاری)`} className="field py-1.5 text-xs" />
      <div className="flex gap-1.5">
        <SubmitButton variant="danger" size="sm">
          همکار است؛ خارج شود
        </SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="px-2 text-xs text-muted">
          انصراف
        </button>
      </div>
      <FormAlert error={state.error} />
    </ActionForm>
  );
}

export function RemovePartnerButton({ userId, name }: { userId: string; name: string }) {
  const [state, action] = useActionState(removeReferralPartnerAction, {});
  return (
    <ActionForm
      action={(fd) => {
        if (!window.confirm(`${name} دوباره در مسابقه ماهانه و جدول آن باشد؟`)) return;
        action(fd);
      }}
      className="grid gap-1"
    >
      <input type="hidden" name="userId" value={userId} />
      <button className="text-xs whitespace-nowrap text-brand hover:underline">بازگرداندن به مسابقه</button>
      <FormAlert error={state.error} />
    </ActionForm>
  );
}
