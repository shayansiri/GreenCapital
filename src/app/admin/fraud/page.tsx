import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/session";
import { FRAUD_KINDS, FRAUD_SEVERITIES, type FraudKind, type FraudSeverity, type FraudStatus } from "@/server/db/schema";
import { FRAUD_KIND_LABEL, FRAUD_SEVERITY_LABEL, lastFraudScan, listFraudAlerts } from "@/server/services/fraud";
import { FRAUD } from "@/config/fraud";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatTile } from "@/components/dashboard/stat-tile";
import { EmptyState } from "@/components/dashboard/empty-state";
import { FraudAlertCard } from "@/components/admin/fraud-alert-card";
import { FraudScanButton } from "@/components/admin/fraud-review";
import { faDateTime, faNum } from "@/lib/format";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "تشخیص تقلب" };

const STATUS_TABS: { id: FraudStatus | "all"; label: string }[] = [
  { id: "new", label: "جدید" },
  { id: "confirmed", label: "تقلب تأییدشده" },
  { id: "dismissed", label: "هشدار اشتباه" },
  { id: "all", label: "همه" },
];

export default async function FraudPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; kind?: string; severity?: string; user?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const status = (STATUS_TABS.some((t) => t.id === sp.status) ? sp.status : "new") as FraudStatus | "all";
  const kind = FRAUD_KINDS.includes(sp.kind as FraudKind) ? (sp.kind as FraudKind) : undefined;
  const severity = FRAUD_SEVERITIES.includes(sp.severity as FraudSeverity) ? (sp.severity as FraudSeverity) : undefined;
  const userId = sp.user && /^[\w-]{8,64}$/.test(sp.user) ? sp.user : undefined;

  const [alerts, open, scannedAt] = await Promise.all([
    listFraudAlerts(db, { status: status === "all" ? undefined : status, kind, severity, userId }),
    listFraudAlerts(db, { status: "open" }),
    lastFraudScan(db),
  ]);
  const fresh = open.filter((a) => a.status === "new");
  const usersAtRisk = new Set(open.flatMap((a) => a.users.map((u) => u.id))).size;
  const userName = userId ? alerts.flatMap((a) => a.users).find((u) => u.id === userId)?.name : undefined;

  const href = (next: { status?: string; kind?: string; severity?: string }) => {
    const q = new URLSearchParams();
    const v = { status, kind, severity, ...next };
    if (v.status && v.status !== "new") q.set("status", v.status);
    if (v.kind) q.set("kind", v.kind);
    if (v.severity) q.set("severity", v.severity);
    if (userId) q.set("user", userId);
    const s = q.toString();
    return `/admin/fraud${s ? `?${s}` : ""}`;
  };
  const chip = (active: boolean) =>
    cn("rounded-full border px-3 py-1 text-sm transition", active ? "border-brand bg-brand text-brand-ink" : "border-line-strong hover:border-brand");

  return (
    <>
      <PageHeader
        title="تشخیص تقلب"
        description={`ورودها، معاملات، پرداخت‌ها و برداشت‌ها هر ${faNum(FRAUD.scanEveryMinutes)} دقیقه بررسی می‌شوند. آخرین بررسی: ${scannedAt ? faDateTime(scannedAt) : "هنوز انجام نشده"}.`}
      />
      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-start">
        <StatTile label="هشدارهای جدید" value={faNum(fresh.length)} icon={<ShieldAlert className="size-4" aria-hidden />} tone={fresh.length ? "attention" : "default"} />
        <StatTile
          label="شدت زیاد (باز)"
          value={faNum(open.filter((a) => a.severity === "high").length)}
          icon={<ShieldAlert className="size-4" aria-hidden />}
          note="جدید یا تأییدشده"
        />
        <StatTile label="کاربران درگیر" value={faNum(usersAtRisk)} icon={<Users className="size-4" aria-hidden />} note="در هشدارهای باز" />
        <FraudScanButton />
      </div>

      <div className="mb-4 grid gap-3">
        <nav className="flex flex-wrap gap-1 justify-self-start rounded-full border border-line p-1 text-sm" aria-label="وضعیت">
          {STATUS_TABS.map((t) => (
            <Link key={t.id} href={href({ status: t.id })} className={cn("rounded-full px-3 py-1", status === t.id ? "bg-surface-2 font-semibold" : "text-muted")}>
              {t.label}
            </Link>
          ))}
        </nav>
        <nav className="flex flex-wrap gap-2" aria-label="نوع">
          <Link href={href({ kind: "" })} className={chip(!kind)}>
            همه انواع
          </Link>
          {FRAUD_KINDS.map((k) => (
            <Link key={k} href={href({ kind: k })} className={chip(kind === k)}>
              {FRAUD_KIND_LABEL[k]}
            </Link>
          ))}
        </nav>
        <nav className="flex flex-wrap gap-2" aria-label="شدت">
          <Link href={href({ severity: "" })} className={chip(!severity)}>
            همه شدت‌ها
          </Link>
          {[...FRAUD_SEVERITIES].reverse().map((s) => (
            <Link key={s} href={href({ severity: s })} className={chip(severity === s)}>
              شدت {FRAUD_SEVERITY_LABEL[s]}
            </Link>
          ))}
        </nav>
        {userId ? (
          <p className="text-sm text-ink-2">
            فقط هشدارهای {userName ?? "این کاربر"} ·{" "}
            <Link href={href({}).replace(/([?&])user=[^&]*&?/, "$1").replace(/[?&]$/, "")} className="text-brand hover:underline">
              نمایش همه کاربران
            </Link>
          </p>
        ) : null}
      </div>

      {alerts.length ? (
        <div className="grid gap-4">
          {alerts.map((a) => (
            <FraudAlertCard key={a.id} alert={a} />
          ))}
        </div>
      ) : (
        <EmptyState icon={<ShieldCheck className="size-5" aria-hidden />} title="هشداری با این فیلتر وجود ندارد" />
      )}
    </>
  );
}
