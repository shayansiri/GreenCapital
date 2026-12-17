"use client";

import { useActionState } from "react";
import { MailCheck } from "lucide-react";
import { forgotPasswordAction } from "@/server/actions/auth";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, {});
  if (state.ok) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-2xl bg-good-soft p-4 text-sm leading-7 text-good ring-1 ring-good/25">
        <MailCheck className="mt-1 size-5 shrink-0" aria-hidden />
        <p>{state.message}</p>
      </div>
    );
  }
  return (
    <ActionForm action={action} className="grid gap-4">
      <Field label="ایمیل" htmlFor="email">
        <input id="email" name="email" type="email" required autoComplete="email" dir="ltr" className="field text-start" placeholder="you@example.com" />
      </Field>
      <FormAlert error={state.error} />
      <SubmitButton size="lg" pendingText="در حال ارسال…">
        ارسال لینک بازیابی
      </SubmitButton>
    </ActionForm>
  );
}
