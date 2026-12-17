import type { Metadata } from "next";
import Link from "next/link";
import { LifeBuoy } from "lucide-react";
import { db } from "@/server/db";
import { TICKET_TYPES, type TicketType } from "@/server/db/schema";
import { listTickets } from "@/server/services/tickets";
import { PageHeader } from "@/components/dashboard/page-header";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TicketTable } from "@/components/tickets/ticket-table";
import { cn } from "@/lib/cn";
import { TICKET_TYPE_SHORT } from "@/lib/labels";

export const metadata: Metadata = { title: "تیکت‌ها" };

export default async function AdminTicketsPage({ searchParams }: { searchParams: Promise<{ type?: string; status?: string }> }) {
  const sp = await searchParams;
  const type = TICKET_TYPES.includes(sp.type as TicketType) ? (sp.type as TicketType) : undefined;
  const showAll = sp.status === "all";
  const rows = await listTickets(db, { type, status: showAll ? undefined : "active" });
  const href = (t?: TicketType, all = showAll) => {
    const q = new URLSearchParams();
    if (t) q.set("type", t);
    if (all) q.set("status", "all");
    const s = q.toString();
    return `/admin/tickets${s ? `?${s}` : ""}`;
  };
  const chip = (active: boolean) =>
    cn("rounded-full border px-3 py-1 text-sm transition", active ? "border-brand bg-brand text-brand-ink" : "border-line-strong hover:border-brand");

  return (
    <>
      <PageHeader title="تیکت‌ها" description="درخواست‌های پاس شدن فاز، احراز هویت و برداشت سود را بررسی و تأیید یا رد کنید." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-2" aria-label="نوع تیکت">
          <Link href={href(undefined)} className={chip(!type)}>
            همه
          </Link>
          {TICKET_TYPES.map((t) => (
            <Link key={t} href={href(t)} className={chip(type === t)}>
              {TICKET_TYPE_SHORT[t]}
            </Link>
          ))}
        </nav>
        <nav className="flex gap-1 rounded-full border border-line p-1 text-sm" aria-label="وضعیت">
          <Link href={href(type, false)} className={cn("rounded-full px-3 py-1", !showAll ? "bg-surface-2 font-semibold" : "text-muted")}>
            باز
          </Link>
          <Link href={href(type, true)} className={cn("rounded-full px-3 py-1", showAll ? "bg-surface-2 font-semibold" : "text-muted")}>
            همه وضعیت‌ها
          </Link>
        </nav>
      </div>
      {rows.length ? (
        <TicketTable rows={rows} hrefBase="/admin/tickets" showUser />
      ) : (
        <EmptyState icon={<LifeBuoy className="size-5" aria-hidden />} title="تیکتی با این فیلتر وجود ندارد" />
      )}
    </>
  );
}
