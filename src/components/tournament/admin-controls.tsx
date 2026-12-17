"use client";

import { useActionState, useState } from "react";
import { disqualifyEntryAction, markPrizePaidAction, reinstateEntryAction, setJackpotSoonAction, tournamentStepAction } from "@/server/actions/tournaments";
import type { ActionState } from "@/server/actions/state";
import { ActionForm } from "@/components/ui/action-form";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";

export function StepButton({
  id,
  step,
  children,
  variant = "secondary",
  confirm,
}: {
  id: string;
  step: "open" | "cancel" | "finalize" | "publish";
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  confirm?: string;
}) {
  const [state, action] = useActionState(tournamentStepAction, {});
  return (
    <ActionForm
      action={(fd) => {
        if (confirm && !window.confirm(confirm)) return;
        action(fd);
      }}
      className="grid gap-1"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="step" value={step} />
      <SubmitButton variant={variant} size="sm">
        {children}
      </SubmitButton>
      <FormAlert error={state.error} />
    </ActionForm>
  );
}

function useEntryAction(fn: (s: ActionState, fd: FormData) => Promise<ActionState>) {
  return useActionState(fn, {});
}

export function DisqualifyControl({ entryId, tournamentId }: { entryId: string; tournamentId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useEntryAction(disqualifyEntryAction);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-bad hover:underline">
        رد صلاحیت
      </button>
    );
  }
  return (
    <ActionForm action={action} className="grid min-w-52 gap-1.5">
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input name="reason" required autoFocus placeholder="دلیل (به معامله‌گر نشان داده می‌شود)" className="field py-1.5 text-xs" />
      <div className="flex gap-1.5">
        <SubmitButton variant="danger" size="sm">
          رد صلاحیت
        </SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="px-2 text-xs text-muted">
          انصراف
        </button>
      </div>
      <FormAlert error={state.error} />
    </ActionForm>
  );
}

export function ReinstateControl({ entryId, tournamentId }: { entryId: string; tournamentId: string }) {
  const [state, action] = useEntryAction(reinstateEntryAction);
  return (
    <ActionForm action={action} className="grid gap-1">
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <SubmitButton variant="ghost" size="sm">
        بازگرداندن
      </SubmitButton>
      <FormAlert error={state.error} />
    </ActionForm>
  );
}

export function PaidControl({ entryId, tournamentId }: { entryId: string; tournamentId: string }) {
  const [state, action] = useEntryAction(markPrizePaidAction);
  return (
    <ActionForm action={action} className="flex min-w-56 flex-wrap items-start gap-1.5">
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input name="reference" required dir="ltr" placeholder="TxID" className="field min-w-0 flex-1 py-1.5 text-start font-mono text-xs" />
      <SubmitButton size="sm">پرداخت شد</SubmitButton>
      <div className="w-full">
        <FormAlert error={state.error} />
      </div>
    </ActionForm>
  );
}

export function JackpotVisibilityControl({ comingSoon }: { comingSoon: boolean }) {
  const [state, action] = useActionState(setJackpotSoonAction, {});
  return (
    <section className={`card grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-center ${comingSoon ? "ring-1 ring-warn/40" : ""}`}>
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">نمایش ترید جک‌پات برای کاربران</h2>
          {comingSoon ? (
            <span className="rounded-full bg-warn/15 px-2.5 py-0.5 text-xs font-semibold text-warn">به‌زودی (بسته)</span>
          ) : (
            <span className="rounded-full bg-good/15 px-2.5 py-0.5 text-xs font-semibold text-good">فعال (قابل مشاهده)</span>
          )}
        </div>
        <p className="text-sm leading-7 text-muted">
          {comingSoon
            ? "در منوی سایت و داشبورد کنار «ترید جک‌پات» برچسب «به‌زودی» می‌خورد و باز نمی‌شود؛ صفحه‌هایش فقط «به‌زودی» نشان می‌دهند و ثبت‌نام در تورنومنت ممکن نیست. شما به‌عنوان مدیر همه‌چیز را می‌بینید تا آماده‌اش کنید."
            : "ترید جک‌پات در منوی سایت و داشبورد با برچسب «داغ» نمایش داده می‌شود و همه می‌توانند آن را ببینند و ثبت‌نام کنند."}
        </p>
        <FormAlert error={state.error} message={state.message} />
      </div>
      <ActionForm
        action={(fd) => {
          if (!comingSoon && !window.confirm("ترید جک‌پات برای کاربران بسته شود و برچسب «به‌زودی» بخورد؟")) return;
          action(fd);
        }}
      >
        <input type="hidden" name="comingSoon" value={comingSoon ? "0" : "1"} />
        <SubmitButton variant={comingSoon ? "primary" : "secondary"} size="md">
          {comingSoon ? "فعال‌سازی و نمایش برای همه" : "تغییر به «به‌زودی»"}
        </SubmitButton>
      </ActionForm>
    </section>
  );
}
