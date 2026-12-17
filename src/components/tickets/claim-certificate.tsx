"use client";

import { useActionState } from "react";
import { Award } from "lucide-react";
import { claimCertificateAction } from "@/server/actions/trader";
import { ActionForm } from "@/components/ui/action-form";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { Field } from "@/components/ui/field";

export function ClaimCertificate({ ticketId, label, details, suggestedName }: { ticketId: string; label: string; details: string; suggestedName: string }) {
  const [state, action] = useActionState(claimCertificateAction, {});
  return (
    <section className="card grid gap-4 border-brand/40 p-5" aria-labelledby="claim-certificate-title">
      <div className="flex items-start gap-3">
        <span className="gem flex size-10 shrink-0 items-center justify-center rounded-xl">
          <Award className="size-5" aria-hidden />
        </span>
        <div>
          <h2 id="claim-certificate-title" className="font-semibold">
            صدور {label}
          </h2>
          <p className="mt-1 text-sm leading-7 text-ink-2">{details}</p>
        </div>
      </div>
      <ActionForm action={action} className="grid gap-3">
        <input type="hidden" name="ticketId" value={ticketId} />
        <Field label="نام شما به انگلیسی" htmlFor="claim-name" hint="همان‌طور که روی گواهی چاپ می‌شود، مثلاً Ali Rezaei. بعد از صدور، اصلاح نام فقط با پشتیبانی ممکن است.">
          <input
            id="claim-name"
            name="holderName"
            required
            maxLength={40}
            dir="ltr"
            autoComplete="name"
            pattern="[A-Za-z][A-Za-z .'\-]*[A-Za-z.]"
            title="فقط حروف انگلیسی"
            defaultValue={suggestedName}
            placeholder="Ali Rezaei"
            className="field text-left"
          />
        </Field>
        <FormAlert error={state.error} />
        <SubmitButton pendingText="در حال صدور…" className="justify-self-start">
          <Award className="size-4" aria-hidden />
          صدور گواهی
        </SubmitButton>
      </ActionForm>
    </section>
  );
}
