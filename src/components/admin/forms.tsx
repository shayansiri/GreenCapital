"use client";

import { useActionState, useRef, useState } from "react";
import Link from "next/link";
import { Dices, Gauge, Keyboard, ListOrdered, Newspaper, ShieldAlert } from "lucide-react";
import {
  approveTicketAction,
  assignCredentialsAction,
  banUserAction,
  createResetLinkAction,
  deleteAccountAction,
  markFailedAction,
  rejectTicketAction,
  saveCertificateAction,
  savePlanAction,
  saveTargetPlanAction,
  setKycAction,
} from "@/server/actions/admin";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { ActionForm } from "@/components/ui/action-form";
import { CopyField } from "@/components/ui/copy-field";
import { PLATFORM } from "@/config/business";
import { toAsciiDigits } from "@/lib/format";
import {
  DEFAULT_RISK_PCT,
  FLOATING_ACTIONS,
  FLOATING_ACTION_LABEL,
  RISK_PHASES,
  RISK_PHASE_LABEL,
  TARGET_RISK_PHASES,
  parseRiskPhases,
  type FloatingRiskAction,
  type RiskPhase,
} from "@/lib/risk-rules";
import { NEWS_WINDOW_TEXT } from "@/lib/news";

function randomPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("") + "!";
}

function CredentialFields({ prefix = "", nextLogin }: { prefix?: string; nextLogin: string }) {
  const pw = useRef<HTMLInputElement>(null);
  const [manual, setManual] = useState(false);
  return (
    <div className="@container grid gap-3">
      <input type="hidden" name="credMode" value={manual ? "manual" : "auto"} />
      {manual ? (
        <div className="grid items-start gap-3 @md:grid-cols-2">
          <Field label="نام کاربری (شماره حساب)" htmlFor={`${prefix}login`}>
            <input
              id={`${prefix}login`}
              name="login"
              required
              defaultValue={nextLogin}
              dir="ltr"
              autoComplete="off"
              inputMode="numeric"
              className="field text-start font-mono"
            />
          </Field>
          <Field label="رمز عبور" htmlFor={`${prefix}password`} hint="خالی: رمز تصادفی">
            <div className="flex gap-1">
              <input id={`${prefix}password`} ref={pw} name="password" dir="ltr" autoComplete="off" className="field text-start font-mono" />
              <button
                type="button"
                onClick={() => {
                  if (pw.current) pw.current.value = randomPassword();
                }}
                className="inline-flex size-[2.6rem] shrink-0 items-center justify-center rounded-[10px] border border-line-strong text-muted hover:border-brand hover:text-brand"
                aria-label="ساخت رمز تصادفی"
                title="ساخت رمز تصادفی"
              >
                <Dices className="size-4" aria-hidden />
              </button>
            </div>
          </Field>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2/60 px-3 py-2.5 ring-1 ring-line">
          <span className="grid gap-0.5 text-sm">
            <span>
              شماره حساب به ترتیب: <span className="ltr font-mono font-semibold">{nextLogin}</span>
            </span>
            <span className="text-xs text-muted">رمز عبور تصادفی ساخته می‌شود و با شماره حساب در داشبورد معامله‌گر نمایش داده می‌شود.</span>
          </span>
        </div>
      )}
      <button
        type="button"
        onClick={() => setManual((m) => !m)}
        aria-pressed={manual}
        className="inline-flex items-center gap-1.5 justify-self-start rounded-lg px-2 py-1 text-sm font-medium text-brand hover:bg-brand-soft"
      >
        {manual ? <ListOrdered className="size-4" aria-hidden /> : <Keyboard className="size-4" aria-hidden />}
        {manual ? "شماره‌دهی خودکار به ترتیب" : "ورود دستی شماره حساب"}
      </button>
    </div>
  );
}

export function AssignCredentialsForm({
  accountId,
  blockedReason,
  returnTo,
  nextLogin,
}: {
  accountId: string;
  blockedReason?: string;
  returnTo: string;
  nextLogin: string;
}) {
  const [state, action] = useActionState(assignCredentialsAction, {});
  return (
    <ActionForm action={action} className="grid gap-3">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <fieldset disabled={Boolean(blockedReason)} className="grid gap-3 disabled:opacity-60">
        <CredentialFields prefix={`${accountId}-`} nextLogin={nextLogin} />
      </fieldset>
      {blockedReason ? <FormAlert error={blockedReason} /> : <FormAlert error={state.error} />}
      <div className="flex justify-end">
        <SubmitButton size="sm" disabled={Boolean(blockedReason)} pendingText="در حال ثبت…">
          ثبت و نمایش به معامله‌گر
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

export function MarkFailedForm({ accountId }: { accountId: string }) {
  const [state, action] = useActionState(markFailedAction, {});
  return (
    <ActionForm action={action} className="grid gap-2">
      <input type="hidden" name="accountId" value={accountId} />
      <Field label="دلیل ناموفق شدن" htmlFor="fail-reason">
        <input id="fail-reason" name="reason" required minLength={3} className="field" placeholder="مثلاً عبور از حد ضرر روزانه" />
      </Field>
      <FormAlert error={state.error} />
      <SubmitButton variant="danger" size="sm" pendingText="در حال ثبت…">
        اعلام ناموفق
      </SubmitButton>
    </ActionForm>
  );
}

export function ApproveTicketForm({
  ticketId,
  issueLabel,
  issueBlockedReason,
  notePlaceholder,
  submitLabel,
  nextLogin = "",
  hint,
  approvedAmount,
}: {
  ticketId: string;
  approvedAmount?: { defaultValue: string; hint: string };
  issueLabel?: string;
  nextLogin?: string;
  hint?: string;
  issueBlockedReason?: string;
  notePlaceholder?: string;
  submitLabel: string;
}) {
  const [state, action] = useActionState(approveTicketAction, {});
  const [issueNow, setIssueNow] = useState(Boolean(issueLabel) && !issueBlockedReason);
  return (
    <ActionForm action={action} className="grid gap-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      {issueLabel ? (
        <div className="grid gap-3 rounded-xl border border-line p-3">
          <label className={cn("flex items-center gap-2 text-sm font-semibold", issueBlockedReason && "opacity-60")}>
            <input
              type="checkbox"
              name="issueNow"
              checked={issueNow}
              disabled={Boolean(issueBlockedReason)}
              onChange={(e) => setIssueNow(e.target.checked)}
              className="size-4 accent-[var(--brand)]"
            />
            همین حالا {issueLabel} را صادر کن
          </label>
          {issueBlockedReason ? <p className="text-xs leading-6 text-warn">{issueBlockedReason}</p> : null}
          {issueNow ? <CredentialFields prefix="approve-" nextLogin={nextLogin} /> : null}
          {!issueNow && !issueBlockedReason ? (
            <p className="text-xs leading-6 text-muted">حساب بعدی ساخته و به همین حساب متصل می‌شود؛ اطلاعات ورود را بعداً از «تخصیص حساب» ثبت کنید.</p>
          ) : null}
        </div>
      ) : null}
      {hint ? <p className="rounded-xl bg-brand-soft px-3 py-2 text-xs leading-6 text-ink-2">{hint}</p> : null}
      {approvedAmount ? (
        <AmountField
          id="approve-amount"
          name="approvedAmount"
          label="سود تأییدشده برای پرداخت (دلار)"
          hint={approvedAmount.hint}
          defaultValue={approvedAmount.defaultValue}
        />
      ) : null}
      <Field label="یادداشت برای معامله‌گر (اختیاری)" htmlFor="approve-note">
        <textarea id="approve-note" name="note" rows={2} className="field leading-7" placeholder={notePlaceholder} />
      </Field>
      <FormAlert error={state.error} />
      <SubmitButton pendingText="در حال ثبت…">{submitLabel}</SubmitButton>
    </ActionForm>
  );
}

export type CertificateDefaults = {
  label: string;
  defaultName: string;
  defaultDate: string;
};

function numberOnly(raw: string) {
  const ascii = toAsciiDigits(raw).replace(/[٫]/g, ".").replace(/[^\d.]/g, "");
  const [whole, ...rest] = ascii.split(".");
  return rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole;
}

function AmountField({ id, name, label, hint, defaultValue }: { id: string; name: string; label: string; hint: string; defaultValue: string }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <div dir="ltr" className="relative">
        <input
          id={id}
          name={name}
          required
          inputMode="decimal"
          autoComplete="off"
          maxLength={13}
          value={value}
          onChange={(e) => setValue(numberOnly(e.target.value))}
          placeholder="1250"
          className="field pe-9 text-left font-mono"
        />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 end-3 flex items-center font-mono text-sm text-muted">
          $
        </span>
      </div>
    </Field>
  );
}

function CertificateFields({ idPrefix, defaultName, defaultDate }: Omit<CertificateDefaults, "label"> & { idPrefix: string }) {
  return (
    <>
      <Field label="نام معامله‌گر به انگلیسی" htmlFor={`${idPrefix}-name`} hint="همان‌طور که روی گواهی چاپ می‌شود، مثلاً Ali Rezaei">
        <input
          id={`${idPrefix}-name`}
          name="certName"
          required
          maxLength={40}
          dir="ltr"
          autoComplete="off"
          pattern="[A-Za-z][A-Za-z .'\-]*[A-Za-z.]"
          title="فقط حروف انگلیسی"
          defaultValue={defaultName}
          placeholder="Ali Rezaei"
          className="field text-left"
        />
      </Field>
      <Field label="تاریخ گواهی (میلادی)" htmlFor={`${idPrefix}-date`}>
        <input id={`${idPrefix}-date`} name="certDate" type="date" required dir="ltr" defaultValue={defaultDate} className="field text-left" />
      </Field>
    </>
  );
}

export function CertificateForm({ ticketId, issued, ...fields }: Omit<CertificateDefaults, "label"> & { ticketId: string; issued: boolean }) {
  const [state, action] = useActionState(saveCertificateAction, {});
  return (
    <ActionForm action={action} className="grid gap-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      <CertificateFields idPrefix="cert" {...fields} />
      <FormAlert error={state.error} message={state.message} />
      <div className="flex justify-end">
        <SubmitButton size="sm" pendingText="در حال ثبت…">
          {issued ? "ذخیره تغییرات گواهی" : "صدور گواهی"}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

export function RejectTicketForm({ ticketId, allowFail }: { ticketId: string; allowFail: boolean }) {
  const [state, action] = useActionState(rejectTicketAction, {});
  return (
    <ActionForm action={action} className="grid gap-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      <Field label="دلیل رد درخواست" htmlFor="reject-reason">
        <textarea id="reject-reason" name="reason" rows={2} required minLength={3} className="field leading-7" placeholder="این متن برای معامله‌گر نمایش داده می‌شود" />
      </Field>
      {allowFail ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="failAccount" className="size-4 accent-[var(--bad)]" />
          حساب را هم ناموفق اعلام کن (قوانین نقض شده است)
        </label>
      ) : null}
      <FormAlert error={state.error} />
      <SubmitButton variant="danger" pendingText="در حال ثبت…">
        رد درخواست
      </SubmitButton>
    </ActionForm>
  );
}

export function KycStatusForm({ userId, current }: { userId: string; current: string }) {
  const [state, action] = useActionState(setKycAction, {});
  return (
    <ActionForm action={action} className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      <Field label="وضعیت احراز هویت" htmlFor="kyc-status">
        <select id="kyc-status" name="status" defaultValue={current} className="field">
          <option value="none">انجام نشده</option>
          <option value="pending">در حال بررسی</option>
          <option value="verified">تأیید شده</option>
          <option value="rejected">رد شده</option>
        </select>
      </Field>
      <FormAlert error={state.error} message={state.message} />
      <SubmitButton variant="secondary" size="sm" pendingText="در حال ذخیره…">
        ذخیره وضعیت
      </SubmitButton>
    </ActionForm>
  );
}

export function BanUserForm({ userId }: { userId: string }) {
  const [state, action] = useActionState(banUserAction, {});
  return (
    <ActionForm action={action} className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      <div className="text-sm font-semibold">مسدود کردن کاربر</div>
      <p className="text-xs leading-6 text-muted">
        کاربر از سایت و پلتفرم خارج می‌شود، معاملات باز حساب‌هایش با قیمت بازار بسته می‌شود و تا رفع مسدودیت نمی‌تواند وارد شود.
      </p>
      <Field label="دلیل (فقط برای مدیران)" htmlFor="ban-reason">
        <input id="ban-reason" name="reason" required minLength={3} className="field" placeholder="مثلاً تخلف از قوانین، حساب تکراری" />
      </Field>
      <FormAlert error={state.error} />
      <SubmitButton variant="danger" size="sm" pendingText="در حال مسدود کردن…">
        مسدود کردن کاربر
      </SubmitButton>
    </ActionForm>
  );
}

export function DeleteAccountForm({ accountId, confirmText, removes }: { accountId: string; confirmText: string; removes: string[] }) {
  const [state, action] = useActionState(deleteAccountAction, {});
  const [typed, setTyped] = useState("");
  return (
    <ActionForm action={action} className="grid gap-2">
      <input type="hidden" name="accountId" value={accountId} />
      <div className="text-sm font-semibold text-bad">حذف حساب گرین تریدر</div>
      <p className="text-xs leading-6 text-muted">
        حساب، معاملات و سفارش‌هایش برای همیشه پاک می‌شود و برنمی‌گردد. تیکت‌ها و سفارش خرید باقی می‌مانند.
      </p>
      {removes.length > 1 ? (
        <div className="rounded-lg bg-bad-soft px-3 py-2 text-xs leading-6 text-bad">
          حساب‌های بعدی این چالش هم حذف می‌شوند:
          <ul className="mt-1 list-inside list-disc">
            {removes.slice(1).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Field label={confirmText === "حذف" ? "برای تأیید «حذف» را بنویسید" : "برای تأیید، شماره حساب را بنویسید"} htmlFor="delete-confirm">
        <input
          id="delete-confirm"
          name="confirm"
          required
          autoComplete="off"
          dir={confirmText === "حذف" ? undefined : "ltr"}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className="field text-start font-mono"
          placeholder={confirmText}
        />
      </Field>
      <FormAlert error={state.error} />
      <SubmitButton variant="danger" size="sm" disabled={toAsciiDigits(typed).trim() !== confirmText} pendingText="در حال حذف…">
        حذف همیشگی حساب
      </SubmitButton>
    </ActionForm>
  );
}

export function ResetLinkForm({ userId }: { userId: string }) {
  const [state, action] = useActionState(createResetLinkAction, {});
  return (
    <ActionForm action={action} className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      <div className="text-sm font-semibold">بازیابی رمز عبور</div>
      <p className="text-xs leading-6 text-muted">اگر ایمیل بازیابی به دست کاربر نمی‌رسد، لینک بسازید و خودتان برایش بفرستید. لینک یک ساعت و یک بار کار می‌کند.</p>
      {state.ok && state.message ? <CopyField label="لینک بازیابی" value={state.message} /> : <FormAlert error={state.error} />}
      <SubmitButton variant="secondary" size="sm" pendingText="در حال ساخت…">
        {state.ok ? "ساخت لینک تازه" : "ساخت لینک بازیابی رمز"}
      </SubmitButton>
    </ActionForm>
  );
}

type PlanValues = {
  id?: string;
  name?: string;
  accountSize?: number;
  priceCents?: number;
  phase1Target?: number;
  phase2Target?: number;
  maxDailyLoss?: number;
  maxTotalLoss?: number;
  minTradingDays?: number;
  leverage?: string;
  profitSplit?: number;
  platform?: string;
  sortOrder?: number;
  isActive?: boolean;
  isPopular?: boolean;
  profitCapEnabled?: boolean;
  profitCapPct?: number;
  profitCapPhases?: string;
  floatingRiskEnabled?: boolean;
  floatingRiskPct?: number;
  floatingRiskPhases?: string;
  floatingRiskAction?: FloatingRiskAction;
  newsPhases?: string;
};

const box = "size-4 accent-[var(--brand)]";

function NewsPhasesFields({ phases, offered, className }: { phases: string; offered: readonly RiskPhase[]; className?: string }) {
  const chosen = parseRiskPhases(phases);
  return (
    <fieldset className={cn("grid content-start gap-3 rounded-xl border border-line p-4", className)}>
      <legend className="px-1">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Newspaper className="size-4 text-warn" aria-hidden />
          معامله روی اخبار مهم
        </span>
      </legend>
      <div className="grid gap-1.5">
        <span className="text-sm font-semibold">ممنوع در این مراحل</span>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {offered.map((ph) => (
            <label key={ph} className="flex items-center gap-2">
              <input type="checkbox" name="newsPhases" value={ph} defaultChecked={chosen.includes(ph)} className={box} />
              {RISK_PHASE_LABEL[ph]}
            </label>
          ))}
        </div>
      </div>
      <p className="text-xs leading-6 text-muted">
        در مراحل تیک‌خورده، از {NEWS_WINDOW_TEXT}‌های ثبت‌شده در{" "}
        <Link href="/admin/news" className="text-brand hover:underline">
          اخبار مهم
        </Link>
        ، معاملات باز نمادهای ارز آن خبر خودکار بسته می‌شوند، سفارش‌های معلق آن‌ها اجرا نمی‌شوند و معامله تازه‌ای روی آن‌ها باز نمی‌شود. بدون تیک، معامله روی خبر در آن مرحله
        آزاد است. مثل قوانین ریسک، تغییر آن ظرف چند ثانیه روی حساب‌های فعال اعمال می‌شود.
      </p>
    </fieldset>
  );
}

function RiskRuleFields({
  formId,
  name,
  title,
  icon,
  enabled,
  pct,
  phases,
  pctLabel,
  hint,
  children,
}: {
  formId: string;
  name: "profitCap" | "floatingRisk";
  title: string;
  icon: React.ReactNode;
  enabled: boolean;
  pct: number;
  phases: string | undefined;
  pctLabel: string;
  hint: string;
  children?: React.ReactNode;
}) {
  const [on, setOn] = useState(enabled);
  const chosen = phases === undefined ? [...RISK_PHASES] : parseRiskPhases(phases);
  return (
    <fieldset className="grid content-start gap-3 rounded-xl border border-line p-4">
      <legend className="px-1">
        <span className="flex items-center gap-2 text-sm font-semibold">
          {icon}
          {title}
        </span>
      </legend>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" name={`${name}Enabled`} checked={on} onChange={(e) => setOn(e.target.checked)} className={box} />
        فعال
      </label>
      <div className={cn("grid gap-3 transition", !on && "opacity-50")}>
        <Field label={pctLabel} htmlFor={`${formId}-${name}Pct`} hint={hint}>
          <input id={`${formId}-${name}Pct`} name={`${name}Pct`} defaultValue={pct} required dir="ltr" inputMode="decimal" className="field max-w-32 text-start" />
        </Field>
        <div className="grid gap-1.5">
          <span className="text-sm font-semibold">در کدام مراحل</span>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {RISK_PHASES.map((ph) => (
              <label key={ph} className="flex items-center gap-2">
                <input type="checkbox" name={`${name}Phases`} value={ph} defaultChecked={chosen.includes(ph)} className={box} />
                {RISK_PHASE_LABEL[ph]}
              </label>
            ))}
          </div>
        </div>
        {children}
      </div>
    </fieldset>
  );
}

export function PlanForm({ plan }: { plan?: PlanValues }) {
  const [state, action] = useActionState(savePlanAction, {});
  const p = plan ?? {};
  const id = p.id ?? "new";
  const num = (label: string, name: string, value: number | undefined, hint?: string) => (
    <Field label={label} htmlFor={`${id}-${name}`} hint={hint}>
      <input id={`${id}-${name}`} name={name} defaultValue={value ?? ""} required dir="ltr" inputMode="decimal" className="field text-start" />
    </Field>
  );
  return (
    <ActionForm action={action} className="grid gap-4">
      {p.id ? <input type="hidden" name="id" value={p.id} /> : null}
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="نام چالش" htmlFor={`${id}-name`} className="sm:col-span-2">
          <input id={`${id}-name`} name="name" defaultValue={p.name ?? ""} required className="field" placeholder="چالش ۵ هزار دلاری" />
        </Field>
        {num("سایز حساب (دلار)", "accountSize", p.accountSize)}
        {num("قیمت (دلار)", "price", p.priceCents != null ? p.priceCents / 100 : undefined)}
        {num("هدف فاز ۱ (٪)", "phase1Target", p.phase1Target)}
        {num("هدف فاز ۲ (٪)", "phase2Target", p.phase2Target)}
        {num("حد ضرر روزانه (٪)", "maxDailyLoss", p.maxDailyLoss)}
        {num("حد ضرر کلی (٪)", "maxTotalLoss", p.maxTotalLoss)}
        {num("حداقل روز معاملاتی", "minTradingDays", p.minTradingDays)}
        {num("سهم معامله‌گر (٪)", "profitSplit", p.profitSplit)}
        <Field label="اهرم" htmlFor={`${id}-leverage`}>
          <input id={`${id}-leverage`} name="leverage" defaultValue={p.leverage ?? "1:100"} required dir="ltr" className="field text-start" />
        </Field>
        <Field label="پلتفرم" htmlFor={`${id}-platform`}>
          <input id={`${id}-platform`} name="platform" defaultValue={p.platform ?? PLATFORM.name} required className="field" />
        </Field>
        {num("ترتیب نمایش", "sortOrder", p.sortOrder ?? 0)}
      </div>
      <div className="grid gap-3">
        <div>
          <h3 className="text-sm font-semibold">قوانین ریسک این بالانس</h3>
          <p className="mt-1 text-xs leading-6 text-muted">
            برخلاف بقیه قوانین که هر سفارش نسخه زمان خرید را نگه می‌دارد، این دو قانون ظرف چند ثانیه روی همه حساب‌های فعال همین چالش هم اعمال می‌شوند و جدول قوانین این بالانس در
            سایت خودکار به‌روز می‌شود. حساب دمو و تورنومنت شامل آن‌ها نیستند.
          </p>
        </div>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <RiskRuleFields
            formId={id}
            name="floatingRisk"
            title="ریسک شناور"
            icon={<ShieldAlert className="size-4 text-bad" aria-hidden />}
            enabled={p.floatingRiskEnabled ?? true}
            pct={p.floatingRiskPct ?? DEFAULT_RISK_PCT}
            phases={p.floatingRiskPhases}
            pctLabel="حد ریسک شناور (٪ از آخرین بالانس)"
            hint="ضرر شناور همه پوزیشن‌های باز (همراه با کمیسیون) نباید به این درصد از بالانس فعلی برسد؛ حد با هر تغییر بالانس دوباره حساب می‌شود."
          >
            <div className="grid gap-1.5">
              <span className="text-sm font-semibold">با رسیدن به حد</span>
              {FLOATING_ACTIONS.map((a) => (
                <label key={a} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="floatingRiskAction" value={a} defaultChecked={(p.floatingRiskAction ?? "close") === a} className={box} />
                  {FLOATING_ACTION_LABEL[a]}
                </label>
              ))}
            </div>
          </RiskRuleFields>
          <RiskRuleFields
            formId={id}
            name="profitCap"
            title="سقف سود روزانه"
            icon={<Gauge className="size-4 text-brand" aria-hidden />}
            enabled={p.profitCapEnabled ?? true}
            pct={p.profitCapPct ?? DEFAULT_RISK_PCT}
            phases={p.profitCapPhases}
            pctLabel="سقف سود روزانه (٪ از بالانس ابتدای روز)"
            hint="با رسیدن اکوییتی به این سود، همه معاملات بسته، سود بیشتر کسر و معامله تا روز معاملاتی بعد متوقف می‌شود."
          />
          <NewsPhasesFields phases={p.newsPhases ?? "funded"} offered={RISK_PHASES} className="lg:col-span-2" />
        </div>
      </div>
      <div className="flex flex-wrap gap-5 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isActive" defaultChecked={p.isActive ?? true} className="size-4 accent-[var(--brand)]" />
          قابل خرید
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isPopular" defaultChecked={p.isPopular ?? false} className="size-4 accent-[var(--brand)]" />
          برچسب «پرطرفدار»
        </label>
      </div>
      <FormAlert error={state.error} />
      <div className="flex justify-end">
        <SubmitButton pendingText="در حال ذخیره…">{p.id ? "ذخیره تغییرات" : "افزودن چالش"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function TargetPlanForm({
  plan,
}: {
  plan: { id: string; name: string; priceCents: number; perUserLimit: number | null; sortOrder: number; isActive: boolean; isPopular: boolean; newsPhases: string };
}) {
  const [state, action] = useActionState(saveTargetPlanAction, {});
  const id = `t-${plan.id}`;
  return (
    <ActionForm action={action} className="grid gap-4">
      <input type="hidden" name="id" value={plan.id} />
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="نام" htmlFor={`${id}-name`} className="sm:col-span-2">
          <input id={`${id}-name`} name="name" defaultValue={plan.name} required className="field" />
        </Field>
        <Field label="قیمت (دلار)" htmlFor={`${id}-price`}>
          <input id={`${id}-price`} name="price" defaultValue={plan.priceCents / 100} required dir="ltr" inputMode="decimal" className="field text-start" />
        </Field>
        <Field label="ترتیب نمایش" htmlFor={`${id}-sortOrder`}>
          <input id={`${id}-sortOrder`} name="sortOrder" defaultValue={plan.sortOrder} dir="ltr" inputMode="numeric" className="field text-start" />
        </Field>
        <Field
          label="سقف خرید برای هر نفر"
          htmlFor={`${id}-perUserLimit`}
          hint="خالی یعنی بدون سقف کلی؛ سقف ۵ بار در ۳۰ روز همیشه برقرار است. ۱ یعنی چالش آشنایی (فقط یک بار)."
          className="sm:col-span-2"
        >
          <input id={`${id}-perUserLimit`} name="perUserLimit" defaultValue={plan.perUserLimit ?? ""} dir="ltr" inputMode="numeric" className="field text-start" />
        </Field>
      </div>
      <NewsPhasesFields phases={plan.newsPhases} offered={TARGET_RISK_PHASES} />
      <div className="flex flex-wrap gap-5 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isActive" defaultChecked={plan.isActive} className={box} />
          قابل خرید
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isPopular" defaultChecked={plan.isPopular} className={box} />
          برچسب «محبوب»
        </label>
      </div>
      <FormAlert error={state.error} />
      <div className="flex justify-end">
        <SubmitButton pendingText="در حال ذخیره…">ذخیره تغییرات</SubmitButton>
      </div>
    </ActionForm>
  );
}
