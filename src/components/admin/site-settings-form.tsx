"use client";

import { useActionState, useState } from "react";
import { saveSiteSettingsAction } from "@/server/actions/admin";
import { ActionForm } from "@/components/ui/action-form";
import { CopyField } from "@/components/ui/copy-field";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";

function Switch({ name, label, hint, checked, onChange }: { name: string; label: string; hint: React.ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition", checked ? "border-brand/40 bg-brand-soft/40" : "border-line")}>
      <input type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 accent-[var(--brand)]" />
      <span className="grid gap-1">
        <span className="text-sm font-semibold">{label}</span>
        <span className="text-xs leading-6 text-muted">{hint}</span>
      </span>
    </label>
  );
}

export type RateView = {
  mode: "manual" | "auto";
  source: "nobitex" | "wallex" | "custom";
  customUrl: string;
  customPath: string;
  customUnit: "toman" | "rial";
  markupPct: number;
  everyMinutes: number;
  maxJumpPct: number;
  lastAt: string | null;
  lastMarket: number | null;
  lastSource: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  stale: boolean;
};

const SOURCES = [
  ["nobitex", "نوبیتکس", "قیمت تتر به ریال در بازار نوبیتکس (api.nobitex.ir)"],
  ["wallex", "والکس", "قیمت تتر به تومان در بازار والکس (api.wallex.ir)"],
  ["custom", "آدرس دلخواه", "هر آدرسی که JSON برمی‌گرداند؛ مسیر عدد و واحد آن را تعیین کنید"],
] as const;

function RateSection({ initial, rate }: { initial: number; rate: RateView }) {
  const [mode, setMode] = useState(rate.mode);
  const [source, setSource] = useState(rate.source);
  return (
    <section className="card grid gap-4 p-5" aria-labelledby="rate-title">
      <h2 id="rate-title" className="font-display text-lg">
        نرخ دلار
      </h2>
      <p className="-mt-2 text-xs leading-6 text-muted">
        قیمت چالش‌ها و ورودی تورنومنت‌ها دلاری است؛ مبلغ درگاه‌های ریالی (پی‌استار و تترامیناتور) با این نرخ حساب می‌شود.
      </p>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2/60 p-1 text-sm ring-1 ring-line sm:max-w-md">
        {(
          [
            ["manual", "دستی"],
            ["auto", "خودکار از بازار"],
          ] as const
        ).map(([value, label]) => (
          <label
            key={value}
            className={cn(
              "flex cursor-pointer items-center justify-center rounded-lg px-2 py-1.5 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand",
              mode === value ? "bg-surface font-semibold text-ink shadow-sm ring-1 ring-line-strong" : "text-muted hover:text-ink",
            )}
          >
            <input type="radio" name="rateMode" value={value} checked={mode === value} onChange={() => setMode(value)} className="sr-only" />
            {label}
          </label>
        ))}
      </div>

      {mode === "manual" ? (
        <Field label="نرخ هر دلار (تومان)" htmlFor="tomanPerUsd">
          <input id="tomanPerUsd" name="tomanPerUsd" defaultValue={initial || ""} dir="ltr" inputMode="decimal" placeholder="مثلاً 85000" className="field text-start font-mono sm:max-w-xs" />
        </Field>
      ) : (
        <>
          <div className={cn("grid gap-1 rounded-xl px-4 py-3 text-sm ring-1", rate.stale || rate.lastError ? "bg-warn-soft ring-warn/30" : "bg-good-soft ring-good/25")}>
            <div>
              نرخ فعلی: <strong className="num">{initial ? `${initial.toLocaleString("fa-IR")} تومان` : "هنوز دریافت نشده"}</strong>
              {rate.lastMarket ? <span className="text-muted"> · قیمت بازار {Math.round(rate.lastMarket).toLocaleString("fa-IR")} تومان</span> : null}
            </div>
            <div className="text-xs text-muted">{rate.lastAt ? `آخرین به‌روزرسانی: ${rate.lastAt}${rate.lastSource ? ` از ${rate.lastSource}` : ""}` : "هنوز به‌روز نشده است."}</div>
            {rate.lastError ? (
              <div className="text-xs leading-6 text-bad">
                آخرین تلاش ناموفق{rate.lastErrorAt ? ` (${rate.lastErrorAt})` : ""}: {rate.lastError}
              </div>
            ) : null}
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-semibold">منبع قیمت</legend>
            {SOURCES.map(([value, label, hint]) => (
              <label key={value} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition has-[:checked]:border-brand/40 has-[:checked]:bg-brand-soft/40">
                <input type="radio" name="rateSource" value={value} checked={source === value} onChange={() => setSource(value)} className="mt-1 size-4 accent-[var(--brand)]" />
                <span className="grid gap-0.5">
                  <span className="text-sm font-semibold">{label}</span>
                  <span className="text-xs leading-6 text-muted">{hint}</span>
                </span>
              </label>
            ))}
            {source !== "custom" ? <p className="text-xs text-muted">اگر این منبع پاسخ ندهد، منبع دیگر (نوبیتکس یا والکس) امتحان می‌شود.</p> : null}
          </fieldset>
          {source === "custom" ? (
            <div className="grid gap-4 sm:grid-cols-[1fr_12rem_8rem]">
              <Field label="آدرس (https)" htmlFor="rateCustomUrl">
                <input id="rateCustomUrl" name="rateCustomUrl" defaultValue={rate.customUrl} dir="ltr" placeholder="https://…" className="field text-start font-mono" />
              </Field>
              <Field label="مسیر قیمت در JSON" htmlFor="rateCustomPath">
                <input id="rateCustomPath" name="rateCustomPath" defaultValue={rate.customPath} dir="ltr" placeholder="data.usd.price" className="field text-start font-mono" />
              </Field>
              <Field label="واحد" htmlFor="rateCustomUnit">
                <select id="rateCustomUnit" name="rateCustomUnit" defaultValue={rate.customUnit} className="field">
                  <option value="toman">تومان</option>
                  <option value="rial">ریال</option>
                </select>
              </Field>
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="افزوده به قیمت بازار (٪)" htmlFor="rateMarkupPct" hint="مثلاً ۱ یعنی ۱٪ بالاتر از قیمت بازار؛ منفی کم می‌کند.">
              <input id="rateMarkupPct" name="rateMarkupPct" defaultValue={rate.markupPct} dir="ltr" inputMode="decimal" className="field text-start font-mono" />
            </Field>
            <Field label="هر چند دقیقه" htmlFor="rateEveryMinutes" hint="۵ تا ۱۴۴۰ دقیقه.">
              <input id="rateEveryMinutes" name="rateEveryMinutes" defaultValue={rate.everyMinutes} dir="ltr" inputMode="numeric" className="field text-start font-mono" />
            </Field>
            <Field label="حداکثر تغییر پذیرفتنی (٪)" htmlFor="rateMaxJumpPct" hint="قیمتی که بیشتر از این با قبلی فرق کند خودکار جایگزین نمی‌شود.">
              <input id="rateMaxJumpPct" name="rateMaxJumpPct" defaultValue={rate.maxJumpPct} dir="ltr" inputMode="decimal" className="field text-start font-mono" />
            </Field>
          </div>
        </>
      )}
      {mode === "manual" ? (
        <>
          <input type="hidden" name="rateSource" value={source} />
          <input type="hidden" name="rateCustomUrl" value={rate.customUrl} />
          <input type="hidden" name="rateCustomPath" value={rate.customPath} />
          <input type="hidden" name="rateCustomUnit" value={rate.customUnit} />
          <input type="hidden" name="rateMarkupPct" value={rate.markupPct} />
          <input type="hidden" name="rateEveryMinutes" value={rate.everyMinutes} />
          <input type="hidden" name="rateMaxJumpPct" value={rate.maxJumpPct} />
        </>
      ) : source !== "custom" ? (
        <>
          <input type="hidden" name="rateCustomUrl" value={rate.customUrl} />
          <input type="hidden" name="rateCustomPath" value={rate.customPath} />
          <input type="hidden" name="rateCustomUnit" value={rate.customUnit} />
        </>
      ) : null}
      <div>
        <SubmitButton name="intent" value="rate-refresh" variant="secondary" size="sm" pendingText="در حال دریافت…">
          به‌روزرسانی همین حالا
        </SubmitButton>
        <p className="mt-1 text-xs text-muted">{mode === "manual" ? "یک بار قیمت را از منبع انتخاب‌شده می‌خواند و در نرخ دستی می‌گذارد." : "همین حالا از منبع می‌خواند، حتی اگر تغییر زیاد باشد."}</p>
      </div>
    </section>
  );
}

export function SiteSettingsForm({
  initial,
  callbackUrl,
  tetraWebhookUrl,
  nowWebhookUrl,
  rate,
}: {
  initial: {
    autoPhase1: boolean;
    afterPayout: "new_account" | "reset";
    demo: boolean;
    paystarEnabled: boolean;
    gatewayId: string;
    hasSignKey: boolean;
    tomanPerUsd: number;
    tetraminatorEnabled: boolean;
    tetraShopId: string;
    hasTetraApiKey: boolean;
    tetraBaseUrl: string;
    tetraMinToman: number;
    tetraMaxToman: number;
    tetraLinkKind: "gateway" | "choice";
    tetraPayPage: string;
    tetraCallbackBase: string;
    nowpaymentsEnabled: boolean;
    nowSandbox: boolean;
    hasNowApiKey: boolean;
    hasNowIpnSecret: boolean;
    nowPayCurrency: string;
    nowCallbackBase: string;
  };
  callbackUrl: string;
  tetraWebhookUrl: string;
  nowWebhookUrl: string;
  rate: RateView;
}) {
  const [state, action] = useActionState(saveSiteSettingsAction, {});
  const [autoPhase1, setAutoPhase1] = useState(initial.autoPhase1);
  const [demo, setDemo] = useState(initial.demo);
  const [paystar, setPaystar] = useState(initial.paystarEnabled);
  const [tetra, setTetra] = useState(initial.tetraminatorEnabled);
  const [now, setNow] = useState(initial.nowpaymentsEnabled);
  const [nowSandbox, setNowSandbox] = useState(initial.nowSandbox);
  const [afterPayout, setAfterPayout] = useState(initial.afterPayout);
  return (
    <ActionForm action={action} className="grid gap-6">
      <section className="card grid gap-4 p-5" aria-labelledby="delivery-title">
        <h2 id="delivery-title" className="font-display text-lg">
          تحویل حساب فاز ۱
        </h2>
        <Switch
          name="autoPhase1"
          label="تحویل خودکار بعد از پرداخت"
          checked={autoPhase1}
          onChange={setAutoPhase1}
          hint="بلافاصله بعد از پرداخت، حساب فاز ۱ شماره حساب بعدی (از ۵۱۲۰۰۰۰۱ به بالا)، رمز تصادفی و سرور پلتفرم می‌گیرد، فعال می‌شود و در داشبورد معامله‌گر نمایش داده می‌شود. خاموش باشد، حساب در «تخصیص حساب» منتظر شما می‌ماند."
        />
      </section>

      <fieldset className="card grid gap-4 p-5">
        <legend className="sr-only">بعد از برداشت سود</legend>
        <h2 className="font-display text-lg">بعد از تأیید برداشت سود</h2>
        {(
          [
            [
              "new_account",
              "حساب واقعی بعدی به ترتیب",
              "حساب فعلی تسویه و بسته می‌شود و حساب واقعی تازه‌ای با همان سایز، شماره حساب بعدی به ترتیب و رمز تصادفی خودکار برای معامله‌گر صادر می‌شود.",
            ],
            ["reset", "ریست همان حساب", "بالانس همان حساب واقعی به سرمایه اولیه برمی‌گردد و معامله‌گر با همان شماره ادامه می‌دهد."],
          ] as const
        ).map(([value, label, hint]) => (
          <label
            key={value}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition",
              afterPayout === value ? "border-brand/40 bg-brand-soft/40" : "border-line",
            )}
          >
            <input
              type="radio"
              name="afterPayout"
              value={value}
              checked={afterPayout === value}
              onChange={() => setAfterPayout(value)}
              className="mt-1 size-4 accent-[var(--brand)]"
            />
            <span className="grid gap-1">
              <span className="text-sm font-semibold">{label}</span>
              <span className="text-xs leading-6 text-muted">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <section className="card grid gap-4 p-5" aria-labelledby="paystar-title">
        <h2 id="paystar-title" className="font-display text-lg">
          درگاه پرداخت پی‌استار
        </h2>
        <Switch
          name="paystarEnabled"
          label="پرداخت با پی‌استار فعال باشد"
          checked={paystar}
          onChange={setPaystar}
          hint="معامله‌گر در صفحه خرید «درگاه پرداخت ریالی (پی‌استار)» را می‌بیند، به صفحه پرداخت پی‌استار می‌رود و بعد از پرداخت به سایت برمی‌گردد. سفارش فقط وقتی پرداخت‌شده ثبت می‌شود که سرور، پرداخت را مستقیماً از پی‌استار تأیید بگیرد."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="شناسه درگاه (gateway_id)" htmlFor="gatewayId" hint="در پنل «پی‌استار من» ← درگاه پرداخت.">
            <input id="gatewayId" name="gatewayId" defaultValue={initial.gatewayId} dir="ltr" autoComplete="off" className="field text-start font-mono" />
          </Field>
          <Field
            label="کلید امضا (sign key)"
            htmlFor="signKey"
            hint={initial.hasSignKey ? "ذخیره شده است (رمزنگاری‌شده). برای تغییر، کلید تازه را وارد کنید؛ خالی بماند، همان قبلی می‌ماند." : "کلیدی که پی‌استار هنگام ساخت درگاه می‌دهد."}
          >
            <input id="signKey" name="signKey" type="password" dir="ltr" autoComplete="new-password" placeholder={initial.hasSignKey ? "••••••••" : ""} className="field text-start font-mono" />
          </Field>
          <CopyField label="آدرس بازگشت (callback) — در پنل پی‌استار ثبت کنید" value={callbackUrl} />
        </div>
      </section>

      <section className="card grid gap-4 p-5" aria-labelledby="tetra-title">
        <h2 id="tetra-title" className="font-display text-lg">
          درگاه پرداخت تترامیناتور
        </h2>
        <Switch
          name="tetraminatorEnabled"
          label="پرداخت با تترامیناتور فعال باشد"
          checked={tetra}
          onChange={setTetra}
          hint="معامله‌گر «درگاه پرداخت ریالی (تترامیناتور)» را می‌بیند و مثل هر درگاه دیگری مستقیم به صفحه پرداخت می‌رود؛ مهلت پرداخت ۶۰ دقیقه است. سفارش فقط وقتی پرداخت‌شده ثبت می‌شود که سرور، پرداخت و مبلغ را مستقیماً از تترامیناتور استعلام کند."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="شناسه فروشگاه" htmlFor="tetraShopId" hint="در پنل تترامیناتور ← اتصال به درگاه.">
            <input id="tetraShopId" name="tetraShopId" defaultValue={initial.tetraShopId} dir="ltr" autoComplete="off" placeholder="257" className="field text-start font-mono" />
          </Field>
          <Field
            label="کلید API (X-API-KEY)"
            htmlFor="tetraApiKey"
            hint={initial.hasTetraApiKey ? "ذخیره شده است (رمزنگاری‌شده). برای تغییر، کلید تازه را وارد کنید؛ خالی بماند، همان قبلی می‌ماند." : "کلید فروشگاه در پنل تترامیناتور."}
          >
            <input
              id="tetraApiKey"
              name="tetraApiKey"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              placeholder={initial.hasTetraApiKey ? "••••••••" : ""}
              className="field text-start font-mono"
            />
          </Field>
          <Field label="آدرس پایه (Base URL)" htmlFor="tetraBaseUrl" hint="فقط اگر تترامیناتور آدرس دیگری داده باشد تغییرش دهید.">
            <input id="tetraBaseUrl" name="tetraBaseUrl" defaultValue={initial.tetraBaseUrl} dir="ltr" autoComplete="off" className="field text-start font-mono" />
          </Field>
          <div className="grid grid-cols-2 items-start gap-2">
            <Field label="حداقل مبلغ (تومان)" htmlFor="tetraMinToman">
              <input id="tetraMinToman" name="tetraMinToman" defaultValue={initial.tetraMinToman} dir="ltr" inputMode="numeric" className="field text-start font-mono" />
            </Field>
            <Field label="حداکثر مبلغ (تومان)" htmlFor="tetraMaxToman">
              <input id="tetraMaxToman" name="tetraMaxToman" defaultValue={initial.tetraMaxToman} dir="ltr" inputMode="numeric" className="field text-start font-mono" />
            </Field>
            <p className="col-span-2 -mt-2 text-xs leading-6 text-muted">محدوده مجاز فروشگاه در تترامیناتور (پیش‌فرض ۵۰٬۰۰۰ تا ۱۰٬۰۰۰٬۰۰۰ تومان)؛ مبلغ بیرون از آن پیش از ساخت فاکتور رد می‌شود.</p>
          </div>
          <fieldset className="grid gap-2 sm:col-span-2">
            <legend className="mb-1 text-sm font-semibold">معامله‌گر به کجا برود</legend>
            {(
              [
                ["gateway", "مستقیم به درگاه شاپرک", "صفحه پرداخت وب فاکتور (آدرس زیر با pay_id همان فاکتور)؛ مثل بقیه درگاه‌ها و بدون ورود به تلگرام."],
                ["choice", "صفحه انتخاب روش پرداخت تترامیناتور", "لینک اصلی فاکتور (url) در تلگرام؛ خریدار خودش بین روش‌های فعال فروشگاه انتخاب می‌کند."],
              ] as const
            ).map(([value, label, hint]) => (
              <label key={value} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition has-[:checked]:border-brand/40 has-[:checked]:bg-brand-soft/40">
                <input type="radio" name="tetraLinkKind" value={value} defaultChecked={initial.tetraLinkKind === value} className="mt-1 size-4 accent-[var(--brand)]" />
                <span className="grid gap-0.5">
                  <span className="text-sm font-semibold">{label}</span>
                  <span className="text-xs leading-6 text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <Field
            label="آدرس صفحه پرداخت مستقیم"
            htmlFor="tetraPayPage"
            className="sm:col-span-2"
            hint="بعد از ساخت فاکتور، {pay_id} با شناسه همان فاکتور جایگزین می‌شود و معامله‌گر به این آدرس می‌رود. خالی بماند، آدرس پیش‌فرض استفاده می‌شود."
          >
            <input
              id="tetraPayPage"
              name="tetraPayPage"
              defaultValue={initial.tetraPayPage}
              dir="ltr"
              autoComplete="off"
              placeholder="https://pay.tetraminator.com/invoice/{pay_id}/bank"
              className="field text-start font-mono"
            />
          </Field>
          <Field
            label="آدرس عمومی وب‌هوک (اختیاری)"
            htmlFor="tetraCallbackBase"
            className="sm:col-span-2"
            hint="خالی بماند، آدرس خود سایت استفاده می‌شود. برای آزمایش روی کامپیوتر (localhost) که تترامیناتور نمی‌پذیرد: آدرس یک تونل، یا آدرسی از webhook.site برای دیدن درخواست‌های تترامیناتور. تأیید پرداخت در هر حال با استعلام از تترامیناتور انجام می‌شود."
          >
            <input
              id="tetraCallbackBase"
              name="tetraCallbackBase"
              defaultValue={initial.tetraCallbackBase}
              dir="ltr"
              autoComplete="off"
              placeholder="https://webhook.site/…"
              className="field text-start font-mono"
            />
          </Field>
          <div className="grid gap-1.5 sm:col-span-2">
            <CopyField label="آدرس وب‌هوک" value={initial.tetraCallbackBase ? `${initial.tetraCallbackBase}/api/payments/tetraminator` : tetraWebhookUrl} />
            <p className="text-xs leading-6 text-muted">
              لازم نیست جایی ثبتش کنید: با هر فاکتور خودکار فرستاده می‌شود (همراه شماره سفارش و یک امضای مخصوص این سایت). این آدرس باید عمومی باشد؛ تترامیناتور آدرس داخلی یا localhost را نمی‌پذیرد.
            </p>
          </div>
        </div>
        <div>
          <SubmitButton name="intent" value="tetra-test" variant="secondary" size="sm" pendingText="در حال آزمایش…">
            آزمایش اتصال
          </SubmitButton>
        </div>
      </section>

      <section className="card grid gap-4 p-5" aria-labelledby="now-title">
        <h2 id="now-title" className="font-display text-lg">
          درگاه پرداخت ارز دیجیتال (NOWPayments)
        </h2>
        <Switch
          name="nowpaymentsEnabled"
          label="پرداخت با ارز دیجیتال فعال باشد"
          checked={now}
          onChange={setNow}
          hint="معامله‌گر در خرید چالش، چالش هدف و ورودی تورنومنت گزینه «پرداخت با ارز دیجیتال» را می‌بیند (نام درگاه نمایش داده نمی‌شود). قیمت همان قیمت دلاری سایت است و نرخ تومان لازم ندارد. سفارش فقط وقتی پرداخت‌شده ثبت می‌شود که سرور، پرداخت را مستقیماً از NOWPayments استعلام کند و کامل‌بودن آن و مبلغ دلاری را ببیند."
        />
        <Switch
          name="nowSandbox"
          label="حالت سندباکس (آزمایشی)"
          checked={nowSandbox}
          onChange={setNowSandbox}
          hint="درخواست‌ها به api-sandbox.nowpayments.io می‌رود و پول واقعی جابه‌جا نمی‌شود. کلیدها باید از حساب سندباکس (account-sandbox.nowpayments.io) باشد؛ کلید حساب اصلی آنجا کار نمی‌کند و برعکس. روی سایت واقعی خاموش باشد."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="کلید API (x-api-key)"
            htmlFor="nowApiKey"
            hint={initial.hasNowApiKey ? "ذخیره شده است (رمزنگاری‌شده). برای تغییر، کلید تازه را وارد کنید؛ خالی بماند، همان قبلی می‌ماند." : "داشبورد NOWPayments ← Settings ← Payments ← API keys."}
          >
            <input id="nowApiKey" name="nowApiKey" type="password" dir="ltr" autoComplete="new-password" placeholder={initial.hasNowApiKey ? "••••••••" : ""} className="field text-start font-mono" />
          </Field>
          <Field
            label="کلید IPN (IPN secret)"
            htmlFor="nowIpnSecret"
            hint={
              initial.hasNowIpnSecret
                ? "ذخیره شده است (رمزنگاری‌شده). برای تغییر، کلید تازه را وارد کنید؛ خالی بماند، همان قبلی می‌ماند."
                : "Settings ← Payments ← Instant payment notifications ← Generate. فقط یک بار نمایش داده می‌شود؛ همان لحظه کپی کنید. بدون آن درگاه فعال نمی‌شود."
            }
          >
            <input id="nowIpnSecret" name="nowIpnSecret" type="password" dir="ltr" autoComplete="new-password" placeholder={initial.hasNowIpnSecret ? "••••••••" : ""} className="field text-start font-mono" />
          </Field>
          <Field
            label="ارز پرداخت (اختیاری)"
            htmlFor="nowPayCurrency"
            hint="کد NOWPayments یک ارز، مثل usdttrc20 (تتر روی ترون، کمترین کارمزد) یا btc. خالی بماند، خریدار در صفحه فاکتور از ارزهای فعال حساب انتخاب می‌کند."
          >
            <input id="nowPayCurrency" name="nowPayCurrency" defaultValue={initial.nowPayCurrency} dir="ltr" autoComplete="off" placeholder="usdttrc20" className="field text-start font-mono" />
          </Field>
          <Field
            label="آدرس عمومی وب‌هوک (اختیاری)"
            htmlFor="nowCallbackBase"
            hint="خالی بماند، آدرس خود سایت استفاده می‌شود. فقط https عمومی (نه localhost یا شبکه داخلی)؛ برای آزمایش روی کامپیوتر آدرس یک تونل بگذارید."
          >
            <input id="nowCallbackBase" name="nowCallbackBase" defaultValue={initial.nowCallbackBase} dir="ltr" autoComplete="off" placeholder="https://…" className="field text-start font-mono" />
          </Field>
          <div className="grid gap-1.5 sm:col-span-2">
            <CopyField label="آدرس اعلان پرداخت (IPN)" value={initial.nowCallbackBase ? `${initial.nowCallbackBase}/api/payments/nowpayments` : nowWebhookUrl} />
            <p className="text-xs leading-6 text-muted">لازم نیست جایی در داشبورد NOWPayments ثبتش کنید: با هر فاکتور خودکار فرستاده می‌شود. سایت باید روی آدرس عمومی (https) باشد.</p>
          </div>
        </div>
        <div>
          <SubmitButton name="intent" value="np-test" variant="secondary" size="sm" pendingText="در حال آزمایش…">
            آزمایش اتصال
          </SubmitButton>
          <p className="mt-1 text-xs text-muted">کلید واردشده (یا ذخیره‌شده) را روی سرور انتخاب‌شده (واقعی یا سندباکس) امتحان می‌کند و ارزهای فعال را نشان می‌دهد. چیزی ذخیره یا ساخته نمی‌شود.</p>
        </div>
      </section>

      <RateSection initial={initial.tomanPerUsd} rate={rate} />

      <section className="card grid gap-4 p-5" aria-labelledby="demo-title">
        <h2 id="demo-title" className="font-display text-lg">
          پرداخت آزمایشی
        </h2>
        <Switch
          name="demo"
          label="پرداخت آزمایشی (بدون کسر وجه) فعال باشد"
          checked={demo}
          onChange={setDemo}
          hint={
            <>
              برای توسعه و نمایش: هر پرداخت بلافاصله و <strong className="text-bad">بدون دریافت پول</strong> تأیید می‌شود. روی سایت واقعی، بعد از راه‌اندازی یک درگاه
              واقعی خاموشش کنید.
            </>
          }
        />
      </section>

      <FormAlert error={state.error} message={state.message} />
      <div className="flex justify-end">
        <SubmitButton pendingText="در حال ذخیره…">ذخیره تنظیمات</SubmitButton>
      </div>
    </ActionForm>
  );
}
