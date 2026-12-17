import { saveVarizaAction } from "@/server/actions/variza";
import type { VarizaSettings } from "@/server/services/site-settings";
import { SubmitButton } from "@/components/ui/submit-button";

export function VarizaSettingsForm({ value, webhookUrl, result }: { value?: VarizaSettings; webhookUrl: string; result?: string }) {
  const field = "w-full rounded-lg border border-current/20 bg-transparent px-3 py-2";
  return (
    <form action={saveVarizaAction} className="card mb-6 grid gap-4 p-5">
      <h2 className="font-display text-xl">کارت به کارت (واریزا)</h2>
      {result === "saved" ? <p role="status">ذخیره شد.</p> : null}
      {result === "keys" ? <p role="alert">ذخیره نشد: کلید API و کلید وب‌هوک را وارد کنید.</p> : null}
      {result === "rate" ? <p role="alert">ذخیره نشد: اول نرخ دلار را تعیین کنید.</p> : null}
      <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={value?.enabled} /> فعال باشد</label>
      <label>کلید API (خالی: بدون تغییر)<input type="password" name="apiKey" autoComplete="off" dir="ltr" className={field} /></label>
      <label>کلید وب‌هوک (خالی: بدون تغییر)<input type="password" name="secret" autoComplete="off" dir="ltr" className={field} /></label>
      <label>افزایش قیمت (٪)<input type="number" name="markupPct" min={0} max={100} step={0.01} defaultValue={value?.markupPct ?? 0} dir="ltr" className={field} /></label>
      <label>مهلت لینک
        <select name="expiresIn" defaultValue={value?.expiresIn ?? "1h"} className={field}>
          <option value="30m">۳۰ دقیقه</option>
          <option value="1h">۱ ساعت</option>
          <option value="2h">۲ ساعت</option>
        </select>
      </label>
      <label>کارت مقصد (اختیاری)<input name="card" defaultValue={value?.card} dir="ltr" className={field} /></label>
      <p className="text-sm text-muted">آدرس وب‌هوک: <span dir="ltr">{webhookUrl}</span></p>
      <SubmitButton pendingText="در حال ذخیره…">ذخیره کارت به کارت</SubmitButton>
    </form>
  );
}
