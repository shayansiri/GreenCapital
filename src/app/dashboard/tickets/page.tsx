import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { listTickets } from "@/server/services/tickets";
import { PageHeader } from "@/components/dashboard/page-header";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TicketTable } from "@/components/tickets/ticket-table";
import { buttonClass } from "@/components/ui/button";
import { LinkPending } from "@/components/ui/link-pending";
import { ThemeArt } from "@/components/ui/art";
import targetLight from "@/assets/landing/target-light.webp";
import targetDark from "@/assets/landing/target-dark.webp";

export const metadata: Metadata = { title: "تیکت‌ها" };

export default async function TicketsPage() {
  const user = await requireUser();
  const rows = await listTickets(db, { userId: user.id });
  return (
    <>
      <PageHeader
        title="تیکت‌ها"
        description="اعلام پاس شدن فازها، احراز هویت، برداشت سود و هر سؤال دیگر از اینجا ثبت و پیگیری می‌شود."
        actions={
          <Link href="/dashboard/tickets/new" className={buttonClass("primary", "md")}>
            <LinkPending><Plus className="size-4" aria-hidden /></LinkPending>
            تیکت جدید
          </Link>
        }
      />
      {rows.length ? (
        <TicketTable rows={rows} hrefBase="/dashboard/tickets" />
      ) : (
        <EmptyState
          art={<ThemeArt light={targetLight} dark={targetDark} sizes="112px" />}
          title="هنوز تیکتی ثبت نکرده‌اید"
          body="وقتی به هدف سود یک فاز رسیدید یا خواستید سود برداشت کنید، از همین‌جا درخواست ثبت کنید."
          action={
            <Link href="/dashboard/tickets/new" className={buttonClass("primary", "md")}>
              <LinkPending><Plus className="size-4" aria-hidden /></LinkPending>
              ثبت اولین تیکت
            </Link>
          }
        />
      )}
    </>
  );
}
