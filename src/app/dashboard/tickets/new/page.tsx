import type { Metadata } from "next";
import { db } from "@/server/db";
import { TICKET_TYPES, type TicketType } from "@/server/db/schema";
import { requireUser } from "@/server/auth/session";
import { ticketAccountOptions } from "@/server/services/tickets";
import { PageHeader } from "@/components/dashboard/page-header";
import { PAYOUT_METHODS } from "@/config/business";
import { TicketForm } from "./ticket-form";

export const metadata: Metadata = { title: "تیکت جدید" };

export default async function NewTicketPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; account?: string }>;
}) {
  const user = await requireUser();
  const { type, account } = await searchParams;
  const options = await ticketAccountOptions(db, user.id);
  const initialType = TICKET_TYPES.includes(type as TicketType) ? (type as TicketType) : undefined;
  return (
    <>
      <PageHeader
        title="تیکت جدید"
        description="نوع درخواست را انتخاب کنید. فهرست حساب‌ها فقط حساب‌هایی را نشان می‌دهد که شرایط همان درخواست را دارند."
      />
      <TicketForm
        options={options}
        initialType={initialType}
        initialAccount={account}
        kycStatus={user.kycStatus}
        payoutMethods={PAYOUT_METHODS.map((m) => ({ id: m.id, label: m.label, addressLabel: m.addressLabel, placeholder: m.placeholder }))}
      />
    </>
  );
}
