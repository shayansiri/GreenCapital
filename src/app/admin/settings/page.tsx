import type { Metadata } from "next";
import { db } from "@/server/db";
import { getSiteSettings } from "@/server/services/site-settings";
import { rateStale } from "@/server/services/dollar-rate";
import { RATE_SOURCE_LABEL } from "@/server/dollar-rate";
import { faDateTime } from "@/lib/format";
import { siteOrigin } from "@/server/request";
import { PageHeader } from "@/components/dashboard/page-header";
import { VarizaSettingsForm } from "@/components/admin/variza-settings-form";
import { SiteSettingsForm } from "@/components/admin/site-settings-form";
import { TriangleAlert } from "lucide-react";

export const metadata: Metadata = { title: "پرداخت و تحویل حساب" };

export default async function AdminSettingsPage({ searchParams }: { searchParams: Promise<{ variza?: string }> }) {
  const { variza: varizaResult } = await searchParams;
  const [settings, origin] = await Promise.all([getSiteSettings(db), siteOrigin()]);
  const p = settings.payments.paystar;
  const t = settings.payments.tetraminator;
  const n = settings.payments.nowpayments;
  const r = settings.payments.rate;
  return (
    <>
      <PageHeader title="پرداخت و تحویل حساب" description="روش‌های پرداخت (درگاه پی‌استار، درگاه تترامیناتور، پرداخت با ارز دیجیتال و پرداخت آزمایشی)، نرخ دلار، تحویل خودکار حساب فاز ۱ و حساب بعد از برداشت سود." />
      {rateStale(r) ? (
        <p role="status" className="mb-6 flex items-start gap-2 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm leading-7 text-warn">
          <TriangleAlert className="mt-1 size-5 shrink-0" aria-hidden />
          نرخ خودکار دلار مدتی است به‌روز نشده و نرخ قبلی ({settings.payments.tomanPerUsd.toLocaleString("fa-IR")} تومان) استفاده می‌شود. بخش «نرخ دلار» را بررسی کنید.
        </p>
      ) : null}
      {settings.payments.demo ? (
        <p role="status" className="mb-6 flex items-start gap-2 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm leading-7 text-warn">
          <TriangleAlert className="mt-1 size-5 shrink-0" aria-hidden />
          پرداخت آزمایشی روشن است: هر کسی می‌تواند بدون پرداخت پول چالش بخرد. روی سایت واقعی، بعد از راه‌اندازی یک درگاه واقعی آن را خاموش کنید.
        </p>
      ) : null}
      <VarizaSettingsForm result={varizaResult} value={settings.variza} webhookUrl={`${origin.replace(/\/$/, "")}/api/payments/variza`} />
      <SiteSettingsForm
        initial={{
          autoPhase1: settings.delivery.autoPhase1,
          afterPayout: settings.delivery.afterPayout,
          demo: settings.payments.demo,
          paystarEnabled: p.enabled,
          gatewayId: p.gatewayId,
          hasSignKey: Boolean(p.signKeyEnc),
          tomanPerUsd: settings.payments.tomanPerUsd,
          tetraminatorEnabled: t.enabled,
          tetraShopId: t.shopId,
          hasTetraApiKey: Boolean(t.apiKeyEnc),
          tetraBaseUrl: t.baseUrl,
          tetraMinToman: t.minToman,
          tetraMaxToman: t.maxToman,
          tetraLinkKind: t.linkKind,
          tetraPayPage: t.payPage,
          tetraCallbackBase: t.callbackBase,
          nowpaymentsEnabled: n.enabled,
          nowSandbox: n.sandbox,
          hasNowApiKey: Boolean(n.apiKeyEnc),
          hasNowIpnSecret: Boolean(n.ipnSecretEnc),
          nowPayCurrency: n.payCurrency,
          nowCallbackBase: n.callbackBase,
        }}
        callbackUrl={`${origin.replace(/\/$/, "")}/api/payments/paystar`}
        tetraWebhookUrl={`${origin.replace(/\/$/, "")}/api/payments/tetraminator`}
        nowWebhookUrl={`${origin.replace(/\/$/, "")}/api/payments/nowpayments`}
        rate={{
          mode: r.mode,
          source: r.source,
          customUrl: r.customUrl,
          customPath: r.customPath,
          customUnit: r.customUnit,
          markupPct: r.markupPct,
          everyMinutes: r.everyMinutes,
          maxJumpPct: r.maxJumpPct,
          lastAt: r.lastAt ? faDateTime(r.lastAt) : null,
          lastMarket: r.lastMarket,
          lastSource: r.lastSource ? RATE_SOURCE_LABEL[r.lastSource] : null,
          lastError: r.lastError,
          lastErrorAt: r.lastErrorAt ? faDateTime(r.lastErrorAt) : null,
          stale: rateStale(r),
        }}
      />
    </>
  );
}
