import Link from "next/link";
import { Laptop, ShieldAlert, ShieldCheck } from "lucide-react";
import type { AlertView, userDevices } from "@/server/services/fraud";
import { FRAUD_KIND_LABEL, FRAUD_SEVERITY_LABEL } from "@/server/services/fraud";
import { Badge } from "@/components/ui/badge";
import { AdjustableTable } from "@/components/ui/adjustable-table";
import { faDateTime, faNum } from "@/lib/format";
import { profileSummary, type DeviceProfile } from "@/lib/device-profile";
import { shortDevice } from "@/lib/device";
import { cn } from "@/lib/cn";
import { DeviceIdCell } from "./login-history";
import { DeviceKindTag } from "./device-kind";
import { SEVERITY_TONE } from "./fraud-alert-card";

type Device = Awaited<ReturnType<typeof userDevices>>[number];

export function UserFraud({ userId, score, alerts, devices }: { userId: string; score: number; alerts: AlertView[]; devices: Device[] }) {
  const open = alerts.filter((a) => a.status !== "dismissed");
  const tone = score >= 60 ? "bg-bad" : score >= 20 ? "bg-warn" : "bg-good";
  return (
    <section className="card grid gap-4 p-5" aria-labelledby="fraud-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="fraud-title" className="flex items-center gap-2 font-semibold">
          {open.length ? <ShieldAlert className="size-4 text-bad" aria-hidden /> : <ShieldCheck className="size-4 text-good" aria-hidden />}
          ریسک تقلب و دستگاه‌ها
        </h2>
        <Link href={`/admin/fraud?status=all&user=${userId}`} className="text-sm text-brand hover:underline">
          همه هشدارهای این کاربر ←
        </Link>
      </div>
      <div className="grid gap-1.5">
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-ink-2">امتیاز ریسک</span>
          <b className="num text-lg">{faNum(score)} / ۱۰۰</b>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-label="امتیاز ریسک">
          <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.max(score, 2)}%` }} />
        </div>
      </div>
      {open.length ? (
        <ul className="grid gap-2">
          {open.slice(0, 6).map((a) => (
            <li key={a.id} className="flex flex-wrap items-start gap-2 text-sm leading-6">
              <Badge tone={SEVERITY_TONE[a.severity]}>{FRAUD_SEVERITY_LABEL[a.severity]}</Badge>
              <span className="text-xs font-semibold text-muted">{FRAUD_KIND_LABEL[a.kind]}</span>
              <span className="min-w-0 flex-1">{a.title}</span>
            </li>
          ))}
          {open.length > 6 ? <li className="text-xs text-muted">و {faNum(open.length - 6)} هشدار دیگر</li> : null}
        </ul>
      ) : (
        <p className="text-sm text-muted">هشدار بازی برای این کاربر وجود ندارد.</p>
      )}
      <div className="grid gap-2 border-t border-line pt-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Laptop className="size-4 text-muted" aria-hidden />
          دستگاه‌ها
        </h3>
        {devices.length ? (
          <AdjustableTable id="user-devices" className="rounded-xl border border-line">
            <table className="data-table text-[13px]">
              <thead>
                <tr>
                  <th>شناسه دستگاه</th>
                  <th>نوع دستگاه</th>
                  <th>مشخصات</th>
                  <th>مرورگر</th>
                  <th>IPها</th>
                  <th>ورود/خروج</th>
                  <th>معامله</th>
                  <th>کاربران دیگر</th>
                  <th>آخرین بار</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={`${d.deviceId}|${d.fingerprint}`}>
                    <td className="text-end" dir="ltr">
                      <DeviceIdCell deviceId={d.deviceId} fingerprint={d.fingerprint} hardwareId={d.hardwareId} />
                    </td>
                    <td className="text-xs">
                      <DeviceKindTag kind={d.kind} />
                    </td>
                    <td className="max-w-72 text-xs leading-5">
                      {d.automated ? <span className="mb-0.5 block font-semibold text-bad">کنترل با ابزار اتوماسیون</span> : null}
                      <span dir="ltr" className="block text-end">{profileSummary(d.profile)}</span>
                    </td>
                    <td className="text-xs whitespace-nowrap">{d.browser}</td>
                    <td className="text-end font-mono text-xs" dir="ltr">
                      {d.ips.slice(0, 3).join(", ")}
                      {d.ips.length > 3 ? " …" : ""}
                    </td>
                    <td className="num">{faNum(d.logins)}</td>
                    <td className="num">{faNum(d.trades)}</td>
                    <td className={cn("text-xs whitespace-nowrap", d.sameDeviceUsers || d.sameFingerprintUsers || d.sameHardwareUsers ? "font-semibold text-bad" : "text-good")}>
                      {d.sameDeviceUsers ? <span className="block">{faNum(d.sameDeviceUsers)} کاربر با همین دستگاه</span> : null}
                      {d.sameFingerprintUsers ? <span className="block">{faNum(d.sameFingerprintUsers)} کاربر با همین اثر انگشت</span> : null}
                      {d.sameHardwareUsers ? <span className="block">{faNum(d.sameHardwareUsers)} کاربر با همین سخت‌افزار</span> : null}
                      {!d.sameDeviceUsers && !d.sameFingerprintUsers && !d.sameHardwareUsers ? "یکتا" : null}
                    </td>
                    <td className="text-xs whitespace-nowrap text-muted">{faDateTime(d.lastSeen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdjustableTable>
        ) : null}
        {devices.some((d) => d.profile) ? (
          <details className="rounded-xl border border-line">
            <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-ink-2">مشخصات کامل دستگاه‌ها</summary>
            <div className="grid gap-3 border-t border-line p-3 md:grid-cols-2">
              {devices
                .filter((d, i, all) => d.profile && all.findIndex((x) => x.fingerprint === d.fingerprint) === i)
                .map((d) => (
                  <ProfileCard key={`${d.deviceId}|${d.fingerprint}`} fingerprint={d.fingerprint} hardwareId={d.hardwareId} profile={d.profile!} />
                ))}
            </div>
          </details>
        ) : null}
        {devices.length ? null : (
          <p className="text-sm text-muted">هنوز دستگاهی ثبت نشده است (شناسه دستگاه از این نسخه به بعد ثبت می‌شود).</p>
        )}
      </div>
    </section>
  );
}

function ProfileCard({ fingerprint, hardwareId, profile: p }: { fingerprint: string | null; hardwareId: string | null; profile: DeviceProfile }) {
  const rows: [string, React.ReactNode, boolean][] = [
    ["کارت گرافیک", p.gpu, true],
    ["صفحه نمایش", [p.screen, p.dpr ? `DPR ${p.dpr}` : null, p.gamut, p.hdr ? "HDR" : null].filter(Boolean).join(" · "), true],
    ["پردازنده و حافظه", [p.cores ? `${p.cores} CPU` : null, p.memory ? `${p.memory}GB RAM` : null, p.arch].filter(Boolean).join(" · "), true],
    ["سیستم", [p.os ?? p.platform, p.model].filter(Boolean).join(" · "), true],
    ["مرورگر", p.browser, true],
    ["منطقه زمانی و زبان", [p.timezone, p.languages].filter(Boolean).join(" · "), true],
    ["لمسی", p.touch ? `${faNum(p.touch)} نقطه` : "ندارد", false],
    ["باتری", p.battery ? "دارد (لپ‌تاپ، موبایل یا تبلت)" : "دیده نشده", false],
    ["فونت‌های نصب‌شده", p.fonts?.length ? `${faNum(p.fonts.length)} فونت: ${p.fonts.join("، ")}` : null, false],
    ["صداهای سیستم", p.voices != null ? faNum(p.voices) : null, false],
    ["اتوماسیون", p.webdriver ? "بله (navigator.webdriver)" : p.headless ? "مرورگر بدون رابط (headless)" : "خیر", false],
  ];
  return (
    <div className="grid gap-2 rounded-xl bg-surface-2 p-3 text-xs">
      <div className="flex flex-wrap gap-3 font-mono" dir="ltr">
        {fingerprint ? <span>FP {shortDevice(fingerprint)}</span> : null}
        {hardwareId ? <span className="text-muted">HW {shortDevice(hardwareId)}</span> : null}
      </div>
      <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1">
        {rows
          .filter(([, v]) => v)
          .map(([k, v, ltr]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd dir={ltr ? "ltr" : undefined} className={cn("break-words", ltr && "text-end", k === "اتوماسیون" && p.webdriver && "font-semibold text-bad")}>
                {v}
              </dd>
            </div>
          ))}
      </dl>
    </div>
  );
}
