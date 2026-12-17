"use client";

import { useActionState } from "react";
import { changePasswordAction, updateProfileAction } from "@/server/actions/trader";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

export function ProfileForm({ name, phone, email }: { name: string; phone: string; email: string }) {
  const [state, action] = useActionState(updateProfileAction, {});
  return (
    <ActionForm action={action} className="card grid gap-4 p-5">
      <h2 className="font-semibold">اطلاعات شخصی</h2>
      <Field label="نام و نام خانوادگی" htmlFor="name">
        <input id="name" name="name" defaultValue={name} required className="field" />
      </Field>
      <Field label="شماره موبایل" htmlFor="phone">
        <input id="phone" name="phone" defaultValue={phone} required dir="ltr" className="field text-start" />
      </Field>
      <Field label="ایمیل" htmlFor="email" hint="ایمیل ورود قابل تغییر نیست.">
        <input id="email" value={email} disabled dir="ltr" className="field text-start" />
      </Field>
      <FormAlert error={state.error} message={state.message} />
      <div className="flex justify-end">
        <SubmitButton pendingText="در حال ذخیره…">ذخیره</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function PasswordForm() {
  const [state, action] = useActionState(changePasswordAction, {});
  return (
    <ActionForm action={action} className="card grid gap-4 p-5">
      <h2 className="font-semibold">تغییر رمز عبور</h2>
      <Field label="رمز عبور فعلی" htmlFor="current">
        <input id="current" name="current" type="password" required autoComplete="current-password" dir="ltr" className="field text-start" />
      </Field>
      <Field label="رمز عبور جدید" htmlFor="next" hint="حداقل ۸ کاراکتر">
        <input id="next" name="next" type="password" required minLength={8} autoComplete="new-password" dir="ltr" className="field text-start" />
      </Field>
      <Field label="تکرار رمز عبور جدید" htmlFor="confirm">
        <input id="confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" dir="ltr" className="field text-start" />
      </Field>
      <FormAlert error={state.error} message={state.message} />
      <div className="flex justify-end">
        <SubmitButton variant="secondary" pendingText="در حال تغییر…">
          تغییر رمز
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
