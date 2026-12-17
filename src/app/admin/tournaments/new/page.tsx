import type { Metadata } from "next";
import { db } from "@/server/db";
import { newTournamentDefaults } from "@/server/services/tournaments";
import { listPlans } from "@/server/services/plans";
import { PageHeader } from "@/components/dashboard/page-header";
import { TournamentForm } from "@/components/tournament/tournament-form";
import { formValues } from "@/components/tournament/form-values";
import { toTehranInput } from "@/lib/tehran-time";
import { money, sizeLabel } from "@/lib/format";

export const metadata: Metadata = { title: "تورنومنت جدید" };

export default async function NewTournamentPage() {
  const [d, planList] = await Promise.all([newTournamentDefaults(db), listPlans(db)]);
  const values = formValues(d.template, {
    name: "Trade Jackpot",
    description: d.template?.description ?? "",
    startsAt: toTehranInput(d.startsAt),
    endsAt: toTehranInput(d.endsAt),
    registrationEndsAt: "",
    jackpotCarry: String((d.carry?.jackpotCents ?? 0) / 100),
    secondaryCarry: String((d.carry?.secondaryCents ?? 0) / 100),
    carriedFromId: d.carry?.fromId ?? "",
  }, true);
  return (
    <>
      <PageHeader
        eyebrow="Trade Jackpot"
        title="تورنومنت جدید"
        description={
          d.template
            ? "تنظیمات از آخرین تورنومنت برداشته شده است؛ هر عددی را که لازم است تغییر دهید. تا وقتی منتشرش نکنید فقط شما آن را می‌بینید."
            : "همه اعداد پیش‌فرض پیشنهادی‌اند؛ هر کدام را که لازم است تغییر دهید. تا وقتی منتشرش نکنید فقط شما آن را می‌بینید."
        }
      />
      <TournamentForm
        values={values}
        locked={false}
        plans={planList.map((p) => ({ id: p.id, label: `${sizeLabel(p.accountSize)} · ${p.name}${p.isActive ? "" : " (غیرفعال)"}` }))}
        carryNote={
          d.carry
            ? `از «${d.carry.name}» ${money(d.carry.jackpotCents)} جک‌پات و ${money(d.carry.secondaryCents)} استخر جانبی برنده نداشت و اینجا منتقل شده است.`
            : undefined
        }
      />
    </>
  );
}
