import type { Metadata } from "next";
import Link from "next/link";
import { LinkPending } from "@/components/ui/link-pending";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { getTicketDetail, OPEN_STATUSES } from "@/server/services/tickets";
import { closeTicketAction, replyTicketAction } from "@/server/actions/trader";
import { PageHeader } from "@/components/dashboard/page-header";
import { Thread } from "@/components/tickets/thread";
import { ReplyForm } from "@/components/tickets/reply-form";
import { TicketSummary } from "@/components/tickets/ticket-summary";
import { ActionButton } from "@/components/tickets/action-button";
import { Notice } from "@/components/ui/notice";
import { CertificateCard } from "@/components/tickets/certificate-card";
import { ClaimCertificate } from "@/components/tickets/claim-certificate";
import { CERTIFICATE_FOR, CERTIFICATE_LABEL, suggestedHolderName } from "@/server/services/certificates";
import { faId, money } from "@/lib/format";

export const metadata: Metadata = { title: "تیکت" };

export default async function TicketPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { created } = await searchParams;
  const ticket = await getTicketDetail(db, id);
  if (!ticket || ticket.userId !== user.id) notFound();
  const isOpen = OPEN_STATUSES.includes(ticket.status);
  const certificateKind = CERTIFICATE_FOR[ticket.type];
  const claimable = certificateKind && ticket.status === "approved" && !ticket.certificate;
  const suggested = claimable ? await suggestedHolderName(db, user.id, user.name) : "";

  return (
    <>
      <Link href="/dashboard/tickets" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-brand">
        <LinkPending><ArrowRight className="size-4" aria-hidden /></LinkPending>
        همه تیکت‌ها
      </Link>
      <PageHeader eyebrow={`تیکت ${faId(ticket.number)}`} title={ticket.subject} />
      {created ? <Notice>تیکت شما ثبت شد. نتیجه بررسی در همین صفحه نمایش داده می‌شود.</Notice> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="grid min-w-0 gap-5">
          {ticket.certificate ? <CertificateCard certificate={ticket.certificate} /> : null}
          {claimable && certificateKind ? (
            <ClaimCertificate
              ticketId={ticket.id}
              label={CERTIFICATE_LABEL[certificateKind]}
              suggestedName={suggested}
              details={
                certificateKind === "payout"
                  ? `برداشت شما تأیید شد. گواهی برداشت سود با مبلغ تأییدشده (${money(ticket.amountCents ?? 0)}) و نام شما صادر می‌شود.`
                  : "پاس شدن چالش شما تأیید شد. گواهی با سایز حساب و نام شما صادر می‌شود."
              }
            />
          ) : null}
          <Thread messages={ticket.messages} files={ticket.files} viewerId={user.id} />
          {isOpen ? (
            <ReplyForm ticketId={ticket.id} action={replyTicketAction} />
          ) : (
            <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">این تیکت بسته شده است. برای درخواست جدید، تیکت تازه ثبت کنید.</p>
          )}
        </div>
        <div className="grid gap-3 lg:sticky lg:top-6">
          <TicketSummary ticket={ticket} />
          {isOpen ? (
            <ActionButton action={closeTicketAction} fields={{ ticketId: ticket.id }} variant="ghost" pendingText="در حال بستن…">
              انصراف و بستن تیکت
            </ActionButton>
          ) : null}
        </div>
      </div>
    </>
  );
}
