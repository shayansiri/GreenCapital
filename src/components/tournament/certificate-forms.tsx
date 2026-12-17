"use client";

import { useActionState } from "react";
import { Award, Eye, EyeOff } from "lucide-react";
import { adminTournamentCertificateAction, issueTournamentCertificateAction, setCertificatePublicAction } from "@/server/actions/tournaments";
import { ActionForm } from "@/components/ui/action-form";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { Field } from "@/components/ui/field";

export function IssueCertificateForm({ entryId, tournamentId, suggestedName }: { entryId: string; tournamentId: string; suggestedName: string }) {
  const [state, action] = useActionState(issueTournamentCertificateAction, {});
  return (
    <ActionForm action={action} className="grid w-full gap-4 text-start">
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <Field
        label="نام شما روی گواهی (انگلیسی)"
        htmlFor="cert-name"
        hint="همان‌طور که می‌خواهید روی گواهی چاپ شود، با حروف انگلیسی؛ مثلاً Ali Rezaei. بعد از صدور، تغییر نام فقط با پشتیبانی ممکن است."
      >
        <input
          id="cert-name"
          name="holderName"
          defaultValue={suggestedName}
          required
          maxLength={40}
          dir="ltr"
          autoComplete="name"
          placeholder="Ali Rezaei"
          className="field text-left"
        />
      </Field>
      <label className="flex cursor-pointer items-start gap-2 text-sm leading-7">
        <input type="checkbox" name="showPublic" defaultChecked className="mt-1.5 size-4 shrink-0 accent-[var(--brand)]" />
        گواهی من (با همین نام) در تالار افتخارات سایت نمایش داده شود. بعداً هم می‌توانید آن را پنهان کنید.
      </label>
      <FormAlert error={state.error} />
      <SubmitButton variant="gold" size="lg" pendingText="در حال صدور گواهی…">
        <Award className="size-4" aria-hidden />
        صدور گواهی برنده
      </SubmitButton>
    </ActionForm>
  );
}

export function CertificatePublicToggle({ entryId, tournamentId, isPublic }: { entryId: string; tournamentId: string; isPublic: boolean }) {
  const [state, action] = useActionState(setCertificatePublicAction, {});
  return (
    <ActionForm action={action} className="grid justify-items-center gap-1">
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="showPublic" value={isPublic ? "0" : "1"} />
      <SubmitButton variant="ghost" size="sm" pendingText="…">
        {isPublic ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        {isPublic ? "پنهان کردن از تالار افتخارات" : "نمایش در تالار افتخارات"}
      </SubmitButton>
      <FormAlert error={state.error} />
    </ActionForm>
  );
}

export function AdminCertificateNameForm({ entryId, tournamentId, name }: { entryId: string; tournamentId: string; name: string | null }) {
  const [state, action] = useActionState(adminTournamentCertificateAction, {});
  return (
    <ActionForm action={action} className="grid gap-1">
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <div className="flex gap-1.5">
        <input
          name="holderName"
          defaultValue={name ?? ""}
          required
          maxLength={40}
          dir="ltr"
          placeholder="English name"
          aria-label="نام انگلیسی روی گواهی"
          className="field h-9 min-w-0 flex-1 text-left text-sm"
        />
        <SubmitButton variant="secondary" size="sm" pendingText="…">
          {name ? "اصلاح" : "صدور"}
        </SubmitButton>
      </div>
      {state.ok ? <span className="text-xs text-good">{state.message}</span> : null}
      <FormAlert error={state.error} />
    </ActionForm>
  );
}
