import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { ACCOUNT_STATUSES, PHASES, type AccountStatus, type Phase } from "@/server/db/schema";
import { listAccounts } from "@/server/services/accounts";
import { PageHeader } from "@/components/dashboard/page-header";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import { faDate, money, sizeLabel } from "@/lib/format";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, PHASE_LABEL } from "@/lib/labels";
import { AdjustableTable } from "@/components/ui/adjustable-table";

export const metadata: Metadata = { title: "حساب‌های معاملاتی" };

export default async function AdminAccountsPage({ searchParams }: { searchParams: Promise<{ phase?: string; status?: string }> }) {
  const sp = await searchParams;
  const phase = PHASES.includes(sp.phase as Phase) && sp.phase !== "demo" ? (sp.phase as Phase) : undefined;
  const status = ACCOUNT_STATUSES.includes(sp.status as AccountStatus) ? (sp.status as AccountStatus) : undefined;
  const rows = await listAccounts(db, { phase, status });
  const loginOf = new Map(rows.map((r) => [r.id, r.login]));

  const href = (next: { phase?: Phase; status?: AccountStatus }) => {
    const q = new URLSearchParams();
    if (next.phase) q.set("phase", next.phase);
    if (next.status) q.set("status", next.status);
    const s = q.toString();
    return `/admin/accounts${s ? `?${s}` : ""}`;
  };
  const chip = (active: boolean) =>
    cn("rounded-full border px-3 py-1 text-sm", active ? "border-brand bg-brand text-brand-ink" : "border-line-strong hover:border-brand");

  return (
    <>
      <PageHeader title="حساب‌های معاملاتی" description="همه حساب‌ها با مرحله، وضعیت و حسابی که از آن آمده‌اند." />
      <div className="mb-4 grid gap-2">
        <nav className="flex flex-wrap gap-2" aria-label="مرحله">
          <Link href={href({ status })} className={chip(!phase)}>
            همه مراحل
          </Link>
          {PHASES.filter((p) => p !== "demo").map((p) => (
            <Link key={p} href={href({ phase: p, status })} className={chip(phase === p)}>
              {PHASE_LABEL[p]}
            </Link>
          ))}
        </nav>
        <nav className="flex flex-wrap gap-2" aria-label="وضعیت">
          <Link href={href({ phase })} className={chip(!status)}>
            همه وضعیت‌ها
          </Link>
          {ACCOUNT_STATUSES.map((s) => (
            <Link key={s} href={href({ phase, status: s })} className={chip(status === s)}>
              {ACCOUNT_STATUS_LABEL[s]}
            </Link>
          ))}
        </nav>
      </div>
      <AdjustableTable id="admin-accounts" className="card">
        <table className="data-table">
          <thead>
            <tr>
              <th>شماره حساب</th>
              <th>معامله‌گر</th>
              <th>چالش</th>
              <th>مرحله</th>
              <th>وضعیت</th>
              <th>بالانس</th>
              <th>متصل به</th>
              <th>ایجاد</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>
                  <Link href={`/admin/accounts/${a.id}`} className="ltr font-mono font-semibold hover:text-brand">
                    {a.login ? `#${a.login}` : "—"}
                  </Link>
                </td>
                <td className="whitespace-nowrap">
                  <Link href={`/admin/users/${a.userId}`} className="hover:text-brand">
                    {a.userName}
                  </Link>
                </td>
                <td className="whitespace-nowrap">{sizeLabel(a.startingBalance)}</td>
                <td className="whitespace-nowrap">{PHASE_LABEL[a.phase]}</td>
                <td>
                  <Badge tone={ACCOUNT_STATUS_TONE[a.status]}>{ACCOUNT_STATUS_LABEL[a.status]}</Badge>
                </td>
                <td className="num whitespace-nowrap">{a.balanceCents != null ? money(a.balanceCents) : "—"}</td>
                <td className="ltr whitespace-nowrap text-end font-mono text-xs text-muted">
                  {a.parentId ? `#${loginOf.get(a.parentId) ?? "…"}` : "—"}
                </td>
                <td className="whitespace-nowrap text-xs text-muted">{faDate(a.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </AdjustableTable>
    </>
  );
}
