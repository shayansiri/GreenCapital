import type { Metadata } from "next";
import { and, asc, eq, ne } from "drizzle-orm";
import { db } from "@/server/db";
import { plans } from "@/server/db/schema";
import { periodLabel, referralAdmin, type InvitationStatus } from "@/server/services/referrals";
import { TOURNAMENT_PLAN_ID } from "@/server/services/tournament-accounts";
import { PageHeader } from "@/components/dashboard/page-header";
import { Badge } from "@/components/ui/badge";
import { AddPartnerForm, ExcludeFromContest, IssuePrizesButton, ReferralSettingsForm, RemovePartnerButton, VoidControl } from "@/components/referral/admin-controls";
import { faDate, faDateTime, faNum, sizeLabel } from "@/lib/format";

export const metadata: Metadata = { title: "دعوت دوستان" };

const STATUS: Record<InvitationStatus, { label: string; tone: "good" | "neutral" | "warn" | "bad" }> = {
  counted: { label: "موفق", tone: "good" },
  pending: { label: "بدون خرید", tone: "neutral" },
  same_device: { label: "دستگاه مشترک با دعوت‌کننده", tone: "warn" },
  voided: { label: "باطل‌شده", tone: "bad" },
  banned: { label: "مسدود", tone: "bad" },
};

export default async function AdminReferralsPage() {
  const [r, planRows] = await Promise.all([
    referralAdmin(db),
    db.select({ id: plans.id, name: plans.name, size: plans.accountSize, active: plans.isActive }).from(plans).where(and(ne(plans.id, TOURNAMENT_PLAN_ID), eq(plans.kind, "challenge"))).orderBy(asc(plans.accountSize)),
  ]);
  const planOptions = planRows.map((p) => ({ id: p.id, label: `${p.name}${p.active ? "" : " (غیرفعال)"}` }));
  return (
    <>
      <PageHeader
        eyebrow="دعوت دوستان"
        title="دعوت دوستان"
        description="هر کاربر لینک دعوت دارد. دعوتی «موفق» است که دوستِ دعوت‌شده یک چالش را با پرداخت موفق بخرد. با تعداد دعوت تعیین‌شده، یک حساب جایزه خودکار صادر می‌شود؛ جوایز سه نفر اول هر ماه را بعد از بررسی همین‌جا صادر می‌کنید."
      />
      <div className="grid gap-5">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ["ثبت‌نام با لینک دعوت", r.totals.signups],
            ["دعوت موفق", r.totals.counted],
            ["دستگاه مشترک (حساب نمی‌شود)", r.totals.flagged],
          ].map(([label, n]) => (
            <div key={label as string} className="card p-4">
              <div className="text-xs text-muted">{label}</div>
              <div className="num mt-1 font-display text-2xl">{faNum(n as number)}</div>
            </div>
          ))}
        </div>

        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-semibold">جوایز</h2>
          <ReferralSettingsForm threshold={r.settings.threshold} thresholdPlanId={r.settings.thresholdPlanId} prizePlanIds={r.settings.prizePlanIds} plans={planOptions} />
        </section>

        {r.pending.length ? (
          <section className="card grid gap-4 p-5 sm:p-6 ring-1 ring-warn/40">
            <h2 className="font-semibold">ماه‌های تمام‌شده در انتظار صدور جایزه</h2>
            {r.pending.map((p) => (
              <div key={p.period} className="grid gap-3 rounded-2xl bg-surface-2/50 p-4 sm:grid-cols-[1fr_auto] sm:items-start">
                <div>
                  <div className="mb-2 font-semibold">{periodLabel(p.period)}</div>
                  <ol className="grid gap-1 text-sm">
                    {p.ranking.map((row) => (
                      <li key={row.userId} className={`flex flex-wrap items-start gap-x-3 gap-y-1 ${row.rank <= 3 ? "font-semibold" : "text-ink-2"}`}>
                        <span>
                          {faNum(row.rank)}. {row.name} <span className="ltr text-xs text-muted">{row.email}</span> · {faNum(row.invites)} دعوت موفق
                        </span>
                        <span className="font-normal">
                          <ExcludeFromContest userId={row.userId} name={row.name} />
                        </span>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-2 text-xs text-muted">قبل از صدور، دعوت‌های مشکوک این افراد را در جدول پایین بررسی و در صورت لزوم باطل کنید. مجموعه‌های همکار را با «خارج از مسابقه» کنار بگذارید.</p>
                </div>
                <IssuePrizesButton period={p.period} label={periodLabel(p.period)} />
              </div>
            ))}
          </section>
        ) : null}

        <section className="card overflow-x-auto">
          <h2 className="px-5 pt-5 font-semibold">جدول {periodLabel(r.period)} (ماه جاری)</h2>
          {r.ranking.length ? (
            <table className="data-table mt-2">
              <thead>
                <tr>
                  <th>رتبه</th>
                  <th>دعوت‌کننده</th>
                  <th>دعوت موفق</th>
                  <th>رسیدن به این تعداد</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {r.ranking.map((row) => (
                  <tr key={row.userId}>
                    <td className="num">{faNum(row.rank)}</td>
                    <td>
                      {row.name} <span className="ltr block text-xs text-muted">{row.email}</span>
                    </td>
                    <td className="num">{faNum(row.invites)}</td>
                    <td className="text-xs whitespace-nowrap text-ink-2">{faDateTime(row.reachedAt)}</td>
                    <td>
                      <ExcludeFromContest userId={row.userId} name={row.name} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-5 pt-3 pb-5 text-sm text-muted">این ماه هنوز دعوت موفقی ثبت نشده است.</p>
          )}
        </section>

        <section className="card overflow-x-auto">
          <div className="grid gap-4 p-5 sm:p-6">
            <div>
              <h2 className="font-semibold">همکاران (خارج از مسابقه ماهانه)</h2>
              <p className="mt-1 text-sm leading-7 text-muted">
                مجموعه‌های همکار در جدول ماهانه (این صفحه و داشبورد کاربران) نمایش داده نمی‌شوند و جایزه ماهانه نمی‌گیرند؛ رتبه بقیه بدون آن‌ها حساب می‌شود، برای ماه
                جاری و ماه‌هایی که جایزه‌شان هنوز صادر نشده. لینک دعوتشان مثل قبل کار می‌کند و دعوت‌هایشان در فهرست پایین دیده می‌شود.
              </p>
            </div>
            <AddPartnerForm />
          </div>
          {r.partners.length ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>همکار</th>
                  <th>کد دعوت</th>
                  <th>توضیح</th>
                  <th>دعوت موفق این ماه</th>
                  <th>کل دعوت موفق</th>
                  <th>از</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {r.partners.map((p) => (
                  <tr key={p.userId}>
                    <td>
                      {p.name} <span className="ltr block text-xs text-muted">{p.email}</span>
                    </td>
                    <td className="ltr font-mono text-xs">{p.code ?? "—"}</td>
                    <td className="text-sm text-ink-2">{p.note ?? "—"}</td>
                    <td className="num">{faNum(p.monthInvites)}</td>
                    <td className="num">{faNum(p.totalInvites)}</td>
                    <td className="text-xs whitespace-nowrap text-ink-2">{faDate(p.since)}</td>
                    <td>
                      <RemovePartnerButton userId={p.userId} name={p.name} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-5 pb-5 text-sm text-muted">هنوز همکاری از مسابقه خارج نشده است.</p>
          )}
        </section>

        <section className="card overflow-x-auto">
          <h2 className="px-5 pt-5 font-semibold">جوایز صادرشده</h2>
          {r.rewards.length ? (
            <table className="data-table mt-2">
              <thead>
                <tr>
                  <th>کاربر</th>
                  <th>جایزه</th>
                  <th>حساب</th>
                  <th>دعوت موفق</th>
                  <th>تاریخ</th>
                </tr>
              </thead>
              <tbody>
                {r.rewards.map(({ reward, name, email, size }) => (
                  <tr key={reward.id}>
                    <td>
                      {name} <span className="ltr block text-xs text-muted">{email}</span>
                    </td>
                    <td>{reward.kind === "threshold" ? `${faNum(r.settings.threshold)} دعوت موفق` : `نفر ${faNum(reward.rank ?? 0)} ${periodLabel(reward.period)}`}</td>
                    <td className="num whitespace-nowrap">{sizeLabel(size)}</td>
                    <td className="num">{faNum(reward.invites)}</td>
                    <td className="text-xs whitespace-nowrap text-ink-2">{faDate(reward.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-5 pt-3 pb-5 text-sm text-muted">هنوز جایزه‌ای صادر نشده است.</p>
          )}
        </section>

        <section className="card overflow-x-auto">
          <h2 className="px-5 pt-5 font-semibold">ثبت‌نام‌ها با لینک دعوت</h2>
          {r.invitations.length ? (
            <table className="data-table mt-2">
              <thead>
                <tr>
                  <th>دوست دعوت‌شده</th>
                  <th>دعوت‌کننده</th>
                  <th>ثبت‌نام</th>
                  <th>اولین خرید موفق</th>
                  <th>وضعیت</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {r.invitations.map((i) => (
                  <tr key={i.userId}>
                    <td>
                      {i.name} <span className="ltr block text-xs text-muted">{i.email}</span>
                    </td>
                    <td>{i.referrerName}</td>
                    <td className="text-xs whitespace-nowrap text-ink-2">{faDate(i.joinedAt)}</td>
                    <td className="text-xs whitespace-nowrap text-ink-2">{i.successAt ? faDateTime(i.successAt) : "—"}</td>
                    <td>
                      <Badge tone={STATUS[i.status].tone}>{STATUS[i.status].label}</Badge>
                      {i.status === "voided" && i.voidReason ? <span className="block text-xs text-muted">{i.voidReason}</span> : null}
                    </td>
                    <td>
                      <VoidControl userId={i.userId} voided={i.status === "voided"} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-5 pt-3 pb-5 text-sm text-muted">هنوز کسی با لینک دعوت ثبت‌نام نکرده است.</p>
          )}
        </section>
      </div>
    </>
  );
}
