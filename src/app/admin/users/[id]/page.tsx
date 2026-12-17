import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { db } from "@/server/db";
import { getUser } from "@/server/services/users";
import { groupIntoChallenges, listUserAccounts } from "@/server/services/accounts";
import { listTickets } from "@/server/services/tickets";
import { listOrders } from "@/server/services/orders";
import { listLogins, sharedIpUsers } from "@/server/services/logins";
import { LoginHistory } from "@/components/admin/login-history";
import { UserFraud } from "@/components/admin/user-fraud";
import { listFraudAlerts, riskScores, userDevices } from "@/server/services/fraud";
import { PageHeader } from "@/components/dashboard/page-header";
import { ChainStepper } from "@/components/dashboard/challenge-card";
import { TicketTable } from "@/components/tickets/ticket-table";
import { BanUserForm, KycStatusForm, ResetLinkForm } from "@/components/admin/forms";
import { ActionButton } from "@/components/tickets/action-button";
import { unbanUserAction } from "@/server/actions/admin";
import { Notice } from "@/components/ui/notice";
import { Badge } from "@/components/ui/badge";
import { LinkPending } from "@/components/ui/link-pending";
import { faDate, faDateTime, faNum, money, sizeLabel } from "@/lib/format";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, KYC_STATUS_LABEL, KYC_STATUS_TONE, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PHASE_LABEL } from "@/lib/labels";
import { AdjustableTable } from "@/components/ui/adjustable-table";

export const metadata: Metadata = { title: "پرونده معامله‌گر" };

export default async function AdminUserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; open?: string }>;
}) {
  const { id } = await params;
  const { done, open } = await searchParams;
  const user = await getUser(db, id);
  if (!user) notFound();
  const [accounts, userTickets, userOrders, logins, shared, alerts, risk, devices] = await Promise.all([
    listUserAccounts(db, id),
    listTickets(db, { userId: id }),
    listOrders(db, { userId: id }),
    listLogins(db, id),
    sharedIpUsers(db, id),
    listFraudAlerts(db, { userId: id }),
    riskScores(db, [id]),
    userDevices(db, id),
  ]);
  const riskScore = risk.get(id)?.score ?? 0;
  const challenges = groupIntoChallenges(accounts);

  return (
    <>
      <Link href="/admin/users" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-brand">
        <LinkPending><ArrowRight className="size-4" aria-hidden /></LinkPending>
        همه کاربران
      </Link>
      <PageHeader
        title={user.name}
        description={
          <>
            <span className="ltr">{user.email}</span> · <span className="ltr font-mono">{user.phone ?? ""}</span> · عضو از {faDate(user.createdAt)}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {user.bannedAt ? <Badge tone="bad">مسدود</Badge> : null}
            {riskScore ? <Badge tone={riskScore >= 60 ? "bad" : riskScore >= 20 ? "warn" : "neutral"}>ریسک تقلب {faNum(riskScore)}</Badge> : null}
            <Badge tone={KYC_STATUS_TONE[user.kycStatus]}>احراز هویت: {KYC_STATUS_LABEL[user.kycStatus]}</Badge>
          </div>
        }
      />
      {done === "banned" ? (
        <Notice>
          کاربر مسدود شد و از سایت و پلتفرم خارج شد.
          {open ? ` ${faNum(Number(open))} پوزیشن هنوز قیمت نداشت و با اولین قیمت بسته می‌شود.` : ""}
        </Notice>
      ) : null}
      {done === "unbanned" ? <Notice>مسدودیت برداشته شد؛ کاربر دوباره می‌تواند وارد شود.</Notice> : null}
      {done === "deleted" ? <Notice>حساب معاملاتی حذف شد.</Notice> : null}
      {user.bannedAt ? (
        <div className="mb-6 rounded-2xl border border-bad/30 bg-bad-soft px-4 py-3 text-sm leading-7 text-bad">
          این کاربر از {faDateTime(user.bannedAt)} مسدود است{user.banReason ? `: ${user.banReason}` : "."}
        </div>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_18rem]">
        <section className="grid gap-4" aria-labelledby="challenges-title">
          <h2 id="challenges-title" className="font-display text-xl">
            چالش‌ها
          </h2>
          {challenges.length === 0 ? (
            <p className="text-sm text-muted">{userOrders.length ? "این کاربر حساب معاملاتی ندارد." : "این کاربر هنوز چالشی نخریده است."}</p>
          ) : null}
          {challenges.map((c) => (
            <article key={c.orderId} className="card grid gap-4 p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">چالش {sizeLabel(c.accountSize)}</h3>
                <span className="text-xs text-muted">{faDate(c.accounts[0]?.createdAt)}</span>
              </div>
              <ChainStepper accounts={c.accounts} />
              <ul className="divide-y divide-line border-t border-line text-sm">
                {c.accounts.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <Link href={`/admin/accounts/${a.id}`} className="hover:text-brand">
                      {PHASE_LABEL[a.phase]} {a.login ? <span className="ltr font-mono">#{a.login}</span> : <span className="text-muted">(بدون شماره)</span>}
                    </Link>
                    <Badge tone={ACCOUNT_STATUS_TONE[a.status]}>{ACCOUNT_STATUS_LABEL[a.status]}</Badge>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
        <aside className="card grid gap-5 p-5">
          <KycStatusForm userId={user.id} current={user.kycStatus} />
          <div className="border-t border-line pt-5">
            <ResetLinkForm userId={user.id} />
          </div>
          {user.role !== "admin" ? (
            <div className="border-t border-line pt-5">
              {user.bannedAt ? (
                <div className="grid gap-2">
                  <div className="text-sm font-semibold">رفع مسدودیت</div>
                  <p className="text-xs leading-6 text-muted">کاربر دوباره می‌تواند وارد سایت و پلتفرم شود. معاملات بسته‌شده برنمی‌گردند.</p>
                  <ActionButton action={unbanUserAction} fields={{ userId: user.id }} pendingText="در حال ثبت…">
                    رفع مسدودیت
                  </ActionButton>
                </div>
              ) : (
                <BanUserForm userId={user.id} />
              )}
            </div>
          ) : null}
        </aside>
      </div>

      <div className="mt-10">
        <UserFraud userId={user.id} score={riskScore} alerts={alerts} devices={devices} />
      </div>

      <div className="mt-6">
        <LoginHistory logins={logins} shared={shared} />
      </div>

      <h2 className="mt-10 mb-4 font-display text-xl">تیکت‌ها</h2>
      {userTickets.length ? <TicketTable rows={userTickets} hrefBase="/admin/tickets" /> : <p className="text-sm text-muted">تیکتی ثبت نشده است.</p>}

      <h2 className="mt-10 mb-4 font-display text-xl">سفارش‌ها</h2>
      <AdjustableTable id="admin-user-orders" className="card">
        <table className="data-table">
          <thead>
            <tr>
              <th>تاریخ</th>
              <th>چالش</th>
              <th>مبلغ</th>
              <th>کد پیگیری</th>
              <th>وضعیت</th>
            </tr>
          </thead>
          <tbody>
            {userOrders.map((o) => (
              <tr key={o.id}>
                <td className="text-xs text-muted">{faDateTime(o.paidAt ?? o.createdAt)}</td>
                <td>{o.planName}</td>
                <td className="num">
                  {money(o.amountCents)}
                  {o.discountCents ? (
                    <span className="block text-xs text-good">
                      کد <span className="ltr font-mono">{o.discountCode}</span> · −{money(o.discountCents)}
                    </span>
                  ) : null}
                </td>
                <td className="ltr text-end font-mono text-xs">{o.paymentRef ?? "—"}</td>
                <td>
                  <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </AdjustableTable>
    </>
  );
}
