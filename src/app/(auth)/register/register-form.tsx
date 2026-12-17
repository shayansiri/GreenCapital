"use client";

import { useActionState } from "react";
import { registerAction } from "@/server/actions/auth";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

export function RegisterForm({ next, referral }: { next?: string; referral?: string }) {
  const [state, action] = useActionState(registerAction, {});
  return (
    <ActionForm action={action} className="grid gap-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="نام و نام خانوادگی" htmlFor="name">
        <input id="name" name="name" required autoComplete="name" className="field" placeholder="مثلاً سارا محمدی" />
      </Field>
      <Field label="شماره موبایل" htmlFor="phone">
        <input id="phone" name="phone" required inputMode="tel" autoComplete="tel" dir="ltr" className="field text-start" placeholder="09123456789" />
      </Field>
      <Field label="ایمیل" htmlFor="email">
        <input id="email" name="email" type="email" required autoComplete="email" dir="ltr" className="field text-start" placeholder="you@example.com" />
      </Field>
      <Field label="رمز عبور" htmlFor="password" hint="حداقل ۸ کاراکتر">
        <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" dir="ltr" className="field text-start" />
      </Field>
      <Field label="کد معرف (اختیاری)" htmlFor="ref" hint="اگر دوستی تو را دعوت کرده، کد دعوتش را وارد کن.">
        <input
          id="ref"
          name="ref"
          defaultValue={referral ?? ""}
          maxLength={12}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          dir="ltr"
          className="field text-start font-mono uppercase"
          placeholder="مثلاً F4MGSB"
        />
      </Field>
      <FormAlert error={state.error} />
      <SubmitButton size="lg" pendingText="در حال ساخت حساب…">ساخت حساب کاربری</SubmitButton>
    </ActionForm>
  );
}
