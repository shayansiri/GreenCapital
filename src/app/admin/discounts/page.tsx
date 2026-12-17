import type { Metadata } from "next";
import Link from "next/link";
import { Pencil, TicketPercent } from "lucide-react";
import { asc, notInArray } from "drizzle-orm";
import { HIDDEN_PLAN_IDS } from "@/server/services/plans";
import { db } from "@/server/db";
import { plans } from "@/server/db/schema";
import { codePlanIds, listDiscountCodes } from "@/server/services/discounts";
import { toggleDiscountAction } from "@/server/actions/admin";
import { PageHeader } from "@/components/dashboard/page-header";
import { DiscountForm, type DiscountEdit } from "@/components/admin/discount-form";
import { DiscountDelete } from "@/components/admin/discount-delete";
import { buttonClass } from "@/components/ui/button";
import { ActionButton } from "@/components/tickets/action-button";
import { EmptyState } from "@/components/dashboard/empty-state";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { discountLabel } from "@/lib/discount";
import { faDate, faNum, money, sizeLabel } from "@/lib/format";
import type { Tone } from "@/lib/labels";
import { AdjustableTable } from "@/components/ui/adjustable-table";

export const metadata: Metadata = { title: "کدهای تخفیف" };

function statusOf(c: { isActive: boolean; expiresAt: Date | null; maxUses: number | null; usedCount: number }, now: Date): [string, Tone] {
  if (!c.isActive) return ["غیرفعال", "neutral"];
  if (c.expiresAt && c.expiresAt <= now) return ["منقضی", "bad"];
  if (c.maxUses !== null && c.usedCount >= c.maxUses) return ["تمام‌شده", "warn"];
  return ["فعال", "good"];
}

export default async function AdminDiscountsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; updated?: string; deleted?: string; edit?: string }>;
}) {
  const { saved, updated, deleted, edit: editId } = await searchParams;
  const codes = await listDiscountCodes(db);
  const editing = codes.find((c) => c.id === editId);
  const edit: DiscountEdit | undefined = editing && {
    id: editing.id,
    code: editing.code,
    kind: editing.kind,
    value: editing.kind === "fixed" ? editing.value / 100 : editing.value,
    maxUses: editing.maxUses,
    usedCount: editing.usedCount,
    expires: editing.expiresAt ? faDate(editing.expiresAt) : null,
    planIds: codePlanIds(editing),
    note: editing.note,
    isActive: editing.isActive,
  };
  const planList = await db
    .select({ id: plans.id, accountSize: plans.accountSize, isActive: plans.isActive })
    .from(plans)
    .where(notInArray(plans.id, HIDDEN_PLAN_IDS))
    .orderBy(asc(plans.accountSize));
  const now = new Date();
  return (
    <>
      <PageHeader
        title="کدهای تخفیف"
        description="معامله‌گر کد را هنگام خرید چالش وارد می‌کند؛ مبلغ تخفیف از قیمت چالش کم و در سفارش ثبت می‌شود."
      />
      {saved ? <Notice>کد تخفیف ساخته شد.</Notice> : null}
      {updated ? <Notice>تغییرات کد تخفیف ذخیره شد.</Notice> : null}
      {deleted ? <Notice>کد تخفیف حذف شد. خریدهای قبلی با همان کد و مبلغ تخفیف در سابقه مانده‌اند.</Notice> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <section className="min-w-0">
          {codes.length === 0 ? (
            <EmptyState icon={<TicketPercent className="size-5" aria-hidden />} title="هنوز کد تخفیفی نساخته‌اید" body="از فرم کنار صفحه اولین کد را بسازید." />
          ) : (
            <AdjustableTable id="admin-discounts" className="card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>کد</th>
                    <th>تخفیف</th>
                    <th>استفاده</th>
                    <th>تخفیف داده‌شده</th>
                    <th>انقضا</th>
                    <th>وضعیت</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {codes.map((c) => {
                    const [label, tone] = statusOf(c, now);
                    return (
                      <tr key={c.id} className={c.id === edit?.id ? "bg-brand-soft/60" : undefined}>
                        <td>
                          <span className="ltr font-mono font-semibold">{c.code}</span>
                          {c.note ? <div className="text-xs text-muted">{c.note}</div> : null}
                        </td>
                        <td>
                          <span className="whitespace-nowrap">{discountLabel(c)}</span>
                          <span className="block text-xs text-muted">{c.planSizes ? `فقط ${c.planSizes.map(sizeLabel).join("، ")}` : "همه چالش‌ها"}</span>
                        </td>
                        <td className="num whitespace-nowrap">
                          {faNum(c.usedCount)} / {c.maxUses === null ? "∞" : faNum(c.maxUses)}
                        </td>
                        <td className="num whitespace-nowrap text-xs">
                          {money(c.savedCents)}
                          <span className="block text-muted">{faNum(c.paidOrders)} سفارش</span>
                        </td>
                        <td className="whitespace-nowrap text-xs text-muted">{c.expiresAt ? faDate(c.expiresAt) : "بدون انقضا"}</td>
                        <td>
                          <Badge tone={tone}>{label}</Badge>
                        </td>
                        <td className="w-28">
                          <div className="grid gap-1">
                            <ActionButton action={toggleDiscountAction} fields={{ id: c.id, active: c.isActive ? "0" : "1" }} variant={c.isActive ? "ghost" : "secondary"}>
                              {c.isActive ? "غیرفعال کن" : "فعال کن"}
                            </ActionButton>
                            <div className="grid grid-cols-[1fr_auto] items-start gap-1">
                              <Link href={`/admin/discounts?edit=${c.id}#discount-form`} className={buttonClass("secondary", "sm", "gap-1.5")}>
                                <Pencil className="size-3.5" aria-hidden />
                                ویرایش
                              </Link>
                              <DiscountDelete id={c.id} code={c.code} usedCount={c.usedCount} />
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </AdjustableTable>
          )}
        </section>
        <aside id="discount-form" className="card scroll-mt-20 p-5">
          {edit ? (
            <>
              <h2 className="mb-4 font-semibold">
                ویرایش کد <span className="ltr font-mono">{edit.code}</span>
              </h2>
              <DiscountForm key={edit.id} plans={planList} edit={edit} />
              <div className="mt-5 border-t border-line pt-4">
                <DiscountDelete id={edit.id} code={edit.code} usedCount={edit.usedCount} label />
              </div>
            </>
          ) : (
            <>
              <h2 className="mb-4 font-semibold">کد جدید</h2>
              <DiscountForm key="new" plans={planList} />
            </>
          )}
        </aside>
      </div>
    </>
  );
}
