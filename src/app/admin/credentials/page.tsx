import type { Metadata } from "next";
import Link from "next/link";
import { inArray } from "drizzle-orm";
import { KeyRound, Link2 } from "lucide-react";
import { db } from "@/server/db";
import { tradingAccounts } from "@/server/db/schema";
import { listAccounts, nextAccountLogin } from "@/server/services/accounts";
import { PageHeader } from "@/components/dashboard/page-header";
import { EmptyState } from "@/components/dashboard/empty-state";
import { AssignCredentialsForm } from "@/components/admin/forms";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { faDate, faDateTime, sizeLabel } from "@/lib/format";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, KYC_STATUS_LABEL, KYC_STATUS_TONE, PHASE_LABEL } from "@/lib/labels";
import { REQUIRE_KYC_FOR_FUNDED } from "@/config/business";

export const metadata: Metadata = { title: "تخصیص حساب" };

export default async function CredentialsQueuePage({ searchParams }: { searchParams: Promise<{ assigned?: string }> }) {
  const { assigned } = await searchParams;
  const [awaiting, nextLogin] = await Promise.all([listAccounts(db, { status: "awaiting_credentials" }), nextAccountLogin(db)]);
  const parentIds = awaiting.map((a) => a.parentId).filter((x): x is string => Boolean(x));
  const parents = parentIds.length ? await db.select().from(tradingAccounts).where(inArray(tradingAccounts.id, parentIds)) : [];
  const parentOf = new Map(parents.map((p) => [p.id, p]));
  awaiting.sort((a, b) => +a.createdAt - +b.createdAt);

  return (
    <>
      <PageHeader
        title="تخصیص اطلاعات ورود"
        description="هر خرید یک حساب فاز ۱ می‌سازد و هر پاس شدن، حساب مرحله بعد را متصل به همان حساب. نام کاربری، رمز و سرور را اینجا ثبت کنید تا در داشبورد معامله‌گر نمایش داده شود."
      />
      {assigned ? (
        <Notice>
          اطلاعات ورود حساب <span className="ltr font-mono font-semibold">#{assigned}</span> ثبت شد و در داشبورد معامله‌گر نمایش داده می‌شود.
        </Notice>
      ) : null}
      {awaiting.length === 0 ? (
        <EmptyState icon={<KeyRound className="size-5" aria-hidden />} title="صف خالی است" body="همه حساب‌ها اطلاعات ورود دارند." />
      ) : (
        <ul className="grid gap-4">
          {awaiting.map((a) => {
            const parent = a.parentId ? parentOf.get(a.parentId) : undefined;
            const blocked =
              a.phase === "funded" && REQUIRE_KYC_FOR_FUNDED && a.userKyc !== "verified"
                ? "احراز هویت این معامله‌گر تأیید نشده است. پس از تأیید تیکت احراز هویت، حساب واقعی قابل صدور است."
                : undefined;
            return (
              <li key={a.id} id={a.id} className="card scroll-mt-6 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-2/50 px-5 py-3">
                  <div className="min-w-0">
                    <Link href={`/admin/accounts/${a.id}`} className="font-semibold hover:text-brand">
                      {PHASE_LABEL[a.phase]} · {sizeLabel(a.startingBalance)}
                    </Link>
                    <div className="text-xs text-muted">
                      <Link href={`/admin/users/${a.userId}`} className="hover:text-brand">
                        {a.userName}
                      </Link>{" "}
                      · <span className="ltr">{a.userEmail}</span> · منتظر از {faDateTime(a.createdAt)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {a.phase === "funded" ? <Badge tone={KYC_STATUS_TONE[a.userKyc]}>احراز هویت: {KYC_STATUS_LABEL[a.userKyc]}</Badge> : null}
                    <Badge tone={a.phase === "funded" ? "gold" : "warn"}>{PHASE_LABEL[a.phase]}</Badge>
                  </div>
                </div>
                <div className="grid gap-4 p-5">
                  {parent ? (
                    <p className="flex flex-wrap items-center gap-2 rounded-lg bg-brand-soft/60 px-3 py-2 text-sm">
                      <Link2 className="size-4 text-brand" aria-hidden />
                      متصل به {PHASE_LABEL[parent.phase]} <span className="ltr font-mono font-semibold">#{parent.login}</span>
                      <Badge tone={ACCOUNT_STATUS_TONE[parent.status]}>{ACCOUNT_STATUS_LABEL[parent.status]}</Badge>
                      <span className="text-xs text-muted">در {faDate(parent.passedAt)}</span>
                    </p>
                  ) : (
                    <p className="text-sm text-ink-2">حساب اول این چالش (خرید جدید)</p>
                  )}
                  <AssignCredentialsForm accountId={a.id} blockedReason={blocked} returnTo="/admin/credentials" nextLogin={nextLogin} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
