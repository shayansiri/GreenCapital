import Link from "next/link";
import { Laptop, Smartphone, Tablet, TriangleAlert } from "lucide-react";
import type { LoginKind } from "@/server/db/schema";
import { DEVICE_KIND_LABEL, deviceKind, parseUserAgent, shortDevice } from "@/lib/device";
import { faDateTime } from "@/lib/format";
import { AdjustableTable } from "@/components/ui/adjustable-table";

const KIND_LABEL: Record<LoginKind, string> = {
  site: "ورود به سایت",
  register: "ثبت‌نام",
  platform: "ورود به پلتفرم",
  logout: "خروج از سایت",
  platform_logout: "خروج از پلتفرم",
};

type Login = {
  id: string;
  kind: LoginKind;
  ip: string | null;
  userAgent: string | null;
  deviceId: string | null;
  fingerprint: string | null;
  hardwareId: string | null;
  createdAt: Date;
  accountLogin: string | null;
};

export function DeviceIdCell({ deviceId, fingerprint, hardwareId }: { deviceId: string | null; fingerprint: string | null; hardwareId?: string | null }) {
  if (!deviceId && !fingerprint && !hardwareId) return <span className="text-muted">—</span>;
  return (
    <span className="grid gap-0.5 font-mono text-[11px] leading-4 whitespace-nowrap" dir="ltr">
      {deviceId ? <span title={`شناسه دستگاه: ${deviceId}`}>ID {shortDevice(deviceId)}</span> : null}
      {fingerprint ? <span className="text-muted" title={`اثر انگشت دستگاه (مرورگر و سخت‌افزار): ${fingerprint}`}>FP {shortDevice(fingerprint)}</span> : null}
      {hardwareId ? <span className="text-muted" title={`شناسه سخت‌افزار (در همه مرورگرهای همین دستگاه): ${hardwareId}`}>HW {shortDevice(hardwareId)}</span> : null}
    </span>
  );
}
type Shared = { userId: string; name: string; email: string; ips: string[] };

export function DeviceCell({ userAgent }: { userAgent: string | null }) {
  const d = parseUserAgent(userAgent);
  const Icon = d.type === "mobile" ? Smartphone : d.type === "tablet" ? Tablet : Laptop;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={userAgent ?? undefined}>
      <Icon className="size-3.5 shrink-0 text-muted" aria-hidden />
      <span className="font-semibold">{DEVICE_KIND_LABEL[deviceKind(userAgent)]}</span>
      <span>· {d.browser}</span>
      <span className="text-muted">· {d.os}</span>
    </span>
  );
}

export function LoginHistory({ logins, shared }: { logins: Login[]; shared: Shared[] }) {
  return (
    <section className="card grid gap-4 p-5" aria-labelledby="logins-title">
      <h2 id="logins-title" className="font-semibold">
        ورود و خروج‌ها، IP و دستگاه‌ها
      </h2>
      {shared.length ? (
        <div className="flex items-start gap-2 rounded-2xl bg-warn-soft px-4 py-3 text-sm leading-7 text-warn ring-1 ring-warn/25">
          <TriangleAlert className="mt-1 size-4 shrink-0" aria-hidden />
          <div>
            <div className="font-semibold">کاربران دیگر از همین IPها وارد شده‌اند</div>
            <ul className="mt-1 grid gap-0.5">
              {shared.map((u) => (
                <li key={u.userId}>
                  <Link href={`/admin/users/${u.userId}`} className="font-semibold underline-offset-4 hover:underline">
                    {u.name}
                  </Link>{" "}
                  <span className="ltr font-mono text-xs">{u.ips.join("، ")}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {logins.length ? (
        <AdjustableTable id="login-history" className="rounded-xl border border-line">
          <table className="data-table text-[13px]">
            <thead>
              <tr>
                <th>زمان</th>
                <th>نوع</th>
                <th>IP</th>
                <th>دستگاه</th>
                <th>شناسه دستگاه</th>
              </tr>
            </thead>
            <tbody>
              {logins.map((l) => (
                <tr key={l.id}>
                  <td className="text-xs whitespace-nowrap text-muted">{faDateTime(l.createdAt)}</td>
                  <td className="whitespace-nowrap">
                    {KIND_LABEL[l.kind]}
                    {l.accountLogin ? <span className="ltr ms-1 font-mono text-xs text-muted">#{l.accountLogin}</span> : null}
                  </td>
                  <td className="ltr text-end font-mono text-xs">{l.ip ?? "—"}</td>
                  <td className="text-xs">
                    <DeviceCell userAgent={l.userAgent} />
                  </td>
                  <td className="text-end" dir="ltr">
                    <DeviceIdCell deviceId={l.deviceId} fingerprint={l.fingerprint} hardwareId={l.hardwareId} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </AdjustableTable>
      ) : (
        <p className="text-sm text-muted">هنوز ورودی ثبت نشده است (ورودها از این نسخه به بعد ثبت می‌شوند).</p>
      )}
    </section>
  );
}
