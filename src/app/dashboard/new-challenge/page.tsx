import type { Metadata } from "next";
import { db } from "@/server/db";
import { listPlans } from "@/server/services/plans";
import { paymentOptions } from "@/server/services/orders";
import { getSiteSettings } from "@/server/services/site-settings";
import { toPublicPlan } from "@/lib/public-plan";
import { PageHeader } from "@/components/dashboard/page-header";
import { FormAlert } from "@/components/ui/form-alert";
import { getRuleSet } from "@/server/services/site-rules";
import { rulesFor } from "@/lib/site-rules";
import { PurchaseForm } from "./purchase-form";
import { requireUser } from "@/server/auth/session";
import { challengeLimitReason } from "@/server/services/account-limits";
import { targetLimitReason } from "@/server/services/target";
import { targetSizeOf } from "@/lib/target";
import Link from "next/link";

export const metadata: Metadata = { title: "خرید چالش" };

export default async function NewChallengePage({ searchParams }: { searchParams: Promise<{ plan?: string; payment?: string; message?: string }> }) {
  const { plan, payment, message } = await searchParams;
  const user = await requireUser();
  const targets = await listPlans(db, { activeOnly: true, kind: "target" });
  const target = Boolean(plan && targets.some((p) => p.id === plan));
  const [challenges, settings, ruleSet, limit, targetLimits] = await Promise.all([
    target ? Promise.resolve([]) : listPlans(db, { activeOnly: true }),
    getSiteSettings(db),
    getRuleSet(db),
    target ? Promise.resolve(null) : challengeLimitReason(db, user.id),
    target ? Promise.all(targets.map(async (p) => [p.id, await targetLimitReason(db, user.id, p)] as const)) : Promise.resolve([]),
  ]);
  const plans = target ? targets : challenges;
  return (
    <>
      <PageHeader
        title={target ? "خرید چالش هدف" : "خرید چالش"}
        description={
          target
            ? "جایزه را انتخاب کنید، قوانین را بخوانید و بپذیرید. بلافاصله بعد از پرداخت، حساب مرحله چالش با شماره حساب و رمز ورود در داشبورد ← چالش هدف آماده است."
            : settings.delivery.autoPhase1
              ? "سایز حساب را انتخاب کنید، قوانین آن را بخوانید و بپذیرید. بلافاصله بعد از پرداخت، حساب فاز ۱ با شماره حساب و رمز ورود در داشبورد شما آماده است."
              : "سایز حساب را انتخاب کنید، قوانین آن را بخوانید و بپذیرید. بعد از پرداخت، حساب فاز ۱ در داشبورد شما ساخته می‌شود و اطلاعات ورود آن را پشتیبانی تخصیص می‌دهد."
        }
        actions={
          target ? (
            <Link href="/dashboard/new-challenge" className="text-sm text-brand hover:underline">
              چالش‌های دو فازی ←
            </Link>
          ) : targets.length ? (
            <Link href="/dashboard/target" className="text-sm font-semibold text-gold hover:underline">
              چالش هدف (جدید) ←
            </Link>
          ) : undefined
        }
      />
      {limit ? (
        <div className="mb-6">
          <FormAlert error={limit} />
        </div>
      ) : null}
      {payment === "failed" ? (
        <div className="mb-6">
          <FormAlert error={message || "پرداخت انجام نشد."} />
        </div>
      ) : null}
      <PurchaseForm
        key={`${target ? "target" : "challenge"}:${plan ?? ""}`}
        plans={plans.map((p) => toPublicPlan(p))}
        initialPlanId={plan}
        paymentMethods={paymentOptions(settings)}
        termsVersion={ruleSet.version}
        rules={rulesFor(ruleSet.items, "purchase", target ? "target" : "challenge")}
        tomanPerUsd={settings.payments.tomanPerUsd || null}
        targets={target ? Object.fromEntries(targets.map((p) => [p.id, targetSizeOf(p)])) : undefined}
        blocked={Object.fromEntries(targetLimits.filter(([, why]) => why).map(([id, why]) => [id, `${why}.`]))}
      />
    </>
  );
}
