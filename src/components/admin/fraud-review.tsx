"use client";

import { useActionState } from "react";
import { setFraudAlertStatusAction, runFraudScanAction } from "@/server/actions/admin";
import type { FraudStatus } from "@/server/db/schema";
import { ActionForm } from "@/components/ui/action-form";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";

export function FraudReview({ alertId, status, note }: { alertId: string; status: FraudStatus; note: string | null }) {
  const [state, action] = useActionState(setFraudAlertStatusAction, {});
  return (
    <ActionForm action={action} className="grid gap-2">
      <input type="hidden" name="alertId" value={alertId} />
      <textarea
        name="note"
        rows={1}
        defaultValue={note ?? ""}
        maxLength={1000}
        placeholder="یادداشت بررسی (اختیاری)، مثلاً: اعضای یک خانواده با یک مودم"
        className="field min-h-10 text-sm leading-6"
        aria-label="یادداشت بررسی"
      />
      <div className="flex flex-wrap gap-2">
        {status !== "confirmed" ? (
          <SubmitButton name="status" value="confirmed" variant="danger" size="sm" pendingText="در حال ثبت…">
            تقلب است
          </SubmitButton>
        ) : null}
        {status !== "dismissed" ? (
          <SubmitButton name="status" value="dismissed" variant="secondary" size="sm" pendingText="در حال ثبت…">
            هشدار اشتباه است
          </SubmitButton>
        ) : null}
        {status !== "new" ? (
          <SubmitButton name="status" value="new" variant="ghost" size="sm" pendingText="در حال ثبت…">
            بازگرداندن به جدید
          </SubmitButton>
        ) : null}
      </div>
      <FormAlert error={state.error} message={state.message} />
    </ActionForm>
  );
}

export function FraudScanButton() {
  const [state, action] = useActionState(runFraudScanAction, {});
  return (
    <ActionForm action={action} className="grid justify-items-end gap-2">
      <SubmitButton size="sm" pendingText="در حال بررسی…">
        بررسی دوباره همه
      </SubmitButton>
      <FormAlert error={state.error} message={state.message} />
    </ActionForm>
  );
}
