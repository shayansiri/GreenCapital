"use client";

import { useActionState } from "react";
import { resetPasswordAction } from "@/server/actions/auth";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, {});
  return (
    <ActionForm action={action} className="grid gap-4">
      <input type="hidden" name="token" value={token} />
      <Field label="رمز عبور تازه" htmlFor="password" hint="حداقل ۸ کاراکتر">
        <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" dir="ltr" className="field text-start" />
      </Field>
      <Field label="تکرار رمز عبور تازه" htmlFor="confirm">
        <input id="confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" dir="ltr" className="field text-start" />
      </Field>
      <FormAlert error={state.error} />
      <SubmitButton size="lg" pendingText="در حال ذخیره…">
        ذخیره رمز تازه
      </SubmitButton>
    </ActionForm>
  );
}
