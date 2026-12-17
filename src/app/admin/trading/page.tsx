import type { Metadata } from "next";
import { leaderCall } from "@/server/cluster/forward";
import { PageHeader } from "@/components/dashboard/page-header";
import { TradingSettingsForm, type TradingSettingsRow } from "@/components/admin/trading-settings";
import { Notice } from "@/components/ui/notice";
import { StreamdataStatus } from "@/components/admin/streamdata-status";

export const metadata: Metadata = { title: "تنظیمات معاملات" };

export default async function AdminTradingPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const [rows, streamdata] = await Promise.all([leaderCall("tradingRows", {}) as Promise<TradingSettingsRow[]>, leaderCall("streamdataDetails", {})]);
  const version = rows.map((r) => `${r.commissionPerLot}:${r.askMarkupPips}`).join("|");
  return (
    <>
      <PageHeader
        title="تنظیمات معاملات"
        description="کمیسیون هر لات و تغییر قیمت Ask (اسپرد بیشتر یا کمتر از منبع) هر نماد. تغییرات بلافاصله در پلتفرم اعمال می‌شود؛ پوزیشن‌های باز با کمیسیون زمان باز شدن بسته می‌شوند. نمودارها همچنان قیمت Bid را نشان می‌دهند."
      />
      {saved ? <Notice>تغییرات ذخیره و در پلتفرم اعمال شد.</Notice> : null}
      <StreamdataStatus details={streamdata.details} simulated={streamdata.simulated} now={Date.now()} />
      <TradingSettingsForm key={version} rows={rows} />
    </>
  );
}
