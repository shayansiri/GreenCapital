import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Trophy } from "lucide-react";
import { db } from "@/server/db";
import { listTournaments, phaseOf } from "@/server/services/tournaments";
import { PageHeader } from "@/components/dashboard/page-header";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PhaseBadge } from "@/components/tournament/phase-badge";
import { buttonClass } from "@/components/ui/button";
import { faDateTime, faNum, money, sizeLabel } from "@/lib/format";
import { JackpotVisibilityControl } from "@/components/tournament/admin-controls";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";

export const metadata: Metadata = { title: "تورنومنت Trade Jackpot" };

export default async function AdminTournamentsPage() {
  const [list, { comingSoon }] = await Promise.all([listTournaments(db), getJackpotVisibility(db)]);
  const now = new Date();
  return (
    <>
      <PageHeader
        eyebrow="Trade Jackpot"
        title="تورنومنت‌ها"
        description="هر تورنومنت حساب جداگانه با بالانس یکسان به هر شرکت‌کننده می‌دهد. رتبه اول فقط با شروط فوق‌سخت‌گیرانه جک‌پات را می‌برد و رتبه‌های بعدی با شروط خودشان استخر جانبی را تقسیم می‌کنند. همه اعداد را شما تعیین می‌کنید."
        actions={
          <Link href="/admin/tournaments/new" className={buttonClass("primary", "md")}>
            <Plus className="size-4" aria-hidden />
            تورنومنت جدید
          </Link>
        }
      />
      <div className="mb-6">
        <JackpotVisibilityControl comingSoon={comingSoon} />
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<Trophy className="size-5" aria-hidden />} title="هنوز تورنومنتی نساخته‌اید" body="اولین Trade Jackpot را بسازید؛ تا وقتی منتشرش نکنید فقط شما آن را می‌بینید." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>تورنومنت</th>
                <th>زمان‌بندی</th>
                <th>حساب</th>
                <th>ورودی</th>
                <th>شرکت‌کننده</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/admin/tournaments/${t.id}`} className="font-semibold text-brand hover:underline">
                      {t.name}
                    </Link>
                  </td>
                  <td className="text-xs whitespace-nowrap text-ink-2">
                    {faDateTime(t.startsAt)}
                    <span className="block text-muted">تا {faDateTime(t.endsAt)}</span>
                  </td>
                  <td className="num whitespace-nowrap">{sizeLabel(t.startingBalance)}</td>
                  <td className="num whitespace-nowrap">{t.entryFeeCents ? money(t.entryFeeCents) : "رایگان"}</td>
                  <td className="num">
                    {faNum(t.entries)}
                    {t.maxEntries ? <span className="text-muted"> / {faNum(t.maxEntries)}</span> : null}
                  </td>
                  <td>
                    <PhaseBadge phase={phaseOf(t, now)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
