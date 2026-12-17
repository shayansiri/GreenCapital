import Link from "next/link";
import { CandlestickChart } from "lucide-react";
import type { TradingStats } from "@/server/services/trading-stats";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import { faDateTime, faNum, money } from "@/lib/format";
import { cn } from "@/lib/cn";
import { buttonClass } from "@/components/ui/button";
import { LinkPending } from "@/components/ui/link-pending";
import { DeviceCell, DeviceIdCell } from "./login-history";
import { shortDevice } from "@/lib/device";
import { AdjustableTable } from "@/components/ui/adjustable-table";
import { SHORT_TRADE_SECONDS } from "@/config/business";

const REASON = { manual: "دستی", sl: "حد ضرر", tp: "حد سود", breach: "عبور از حد ضرر", admin: "پشتیبانی", profit_cap: "سقف سود روزانه", floating_risk: "ریسک شناور", demo_refill: "شارژ دوباره دمو", tournament_end: "پایان تورنومنت", target: "رسیدن به هدف", expired: "پایان مهلت", news: "اخبار مهم" } as const;
const px = (symbol: string, p: number | null) => (p == null ? "—" : p.toFixed(INSTRUMENT_MAP[symbol]?.digits ?? 2));

export function TradingSummary({ stats, accountId, minTradingDays }: { stats: TradingStats; accountId: string; minTradingDays?: number }) {
  return (
    <section className="card grid gap-4 p-5" aria-labelledby={`trading-${accountId}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`trading-${accountId}`} className="font-semibold">
          معاملات در پلتفرم
        </h2>
        <Link href={`/trade/${accountId}`} className={buttonClass("secondary", "sm")}>
          <LinkPending><CandlestickChart className="size-4" aria-hidden /></LinkPending>
          مشاهده در پلتفرم
        </Link>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted">روزهای معاملاتی</dt>
          <dd className={cn("font-semibold", minTradingDays !== undefined && stats.tradingDays < minTradingDays && "text-warn")}>
            {faNum(stats.tradingDays)}
            {minTradingDays !== undefined ? ` از ${faNum(minTradingDays)}` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">معاملات بسته‌شده</dt>
          <dd className="font-semibold">
            {faNum(stats.trades)} {stats.trades ? `(${faNum(Math.round((stats.wins * 100) / stats.trades))}٪ سودده)` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">سود خالص</dt>
          <dd className={cn("font-semibold", stats.netCents >= 0 ? "text-good" : "text-bad")}>{money(stats.netCents)}</dd>
          {stats.voidedTrades ? (
            <dd className="mt-0.5 text-xs text-warn">
              {money(stats.voidedCents)} سود از {faNum(stats.voidedTrades)} معامله زیر {faNum(SHORT_TRADE_SECONDS)} ثانیه محاسبه نشد
            </dd>
          ) : null}
        </div>
        <div>
          <dt className="text-xs text-muted">پوزیشن باز</dt>
          <dd className={cn("font-semibold", stats.open.length > 0 && "text-warn")}>{faNum(stats.open.length)}</dd>
        </div>
      </dl>
      {stats.open.length || stats.recent.length ? (
        <AdjustableTable id="trading-summary" className="rounded-lg border border-line">
          <table className="data-table text-[13px]">
            <thead>
              <tr>
                <th>باز شدن</th>
                <th>نماد</th>
                <th>نوع</th>
                <th>حجم</th>
                <th>ورود</th>
                <th>خروج</th>
                <th>دلیل</th>
                <th>سود خالص</th>
                <th>IP</th>
                <th>دستگاه</th>
                <th>شناسه دستگاه</th>
              </tr>
            </thead>
            <tbody>
              {[...stats.open, ...stats.recent].map((t) => {
                const net = (t.profitCents ?? 0) - t.commissionCents;
                const open = t.status === "open";
                return (
                  <tr key={t.id}>
                    <td className="text-xs whitespace-nowrap text-muted">{faDateTime(t.openTime)}</td>
                    <td className="ltr text-end font-mono">{t.symbol}</td>
                    <td className={t.side === "buy" ? "text-good" : "text-bad"}>{t.side === "buy" ? "خرید" : "فروش"}</td>
                    <td className="ltr text-end font-mono">{t.volume.toFixed(2)}</td>
                    <td className="ltr text-end font-mono">{px(t.symbol, t.openPrice)}</td>
                    <td className="ltr text-end font-mono">{open ? "—" : px(t.symbol, t.closePrice)}</td>
                    <td className="text-xs whitespace-nowrap">
                      {open ? <span className="font-semibold text-warn">باز</span> : t.closeReason ? REASON[t.closeReason] : "—"}
                      {t.voidedProfitCents ? (
                        <span className="block text-[11px] text-warn" title={`کمتر از ${faNum(SHORT_TRADE_SECONDS)} ثانیه پس از باز شدن بسته شد`}>
                          {money(t.voidedProfitCents)} سود محاسبه نشد
                        </span>
                      ) : null}
                    </td>
                    <td className={cn("whitespace-nowrap font-semibold", open ? "text-muted" : net >= 0 ? "text-good" : "text-bad")}>{open ? "—" : money(net)}</td>
                    <td className="ltr text-end font-mono text-xs whitespace-nowrap">{t.openIp ?? "—"}</td>
                    <td className="text-xs">{t.openIp || t.openUserAgent ? <DeviceCell userAgent={t.openUserAgent} /> : <span className="text-muted">—</span>}</td>
                    <td className="text-end" dir="ltr">
                      <DeviceIdCell deviceId={t.openDeviceId} fingerprint={t.openFingerprint} hardwareId={t.openHardwareId} />
                      {t.closeDeviceId && t.closeDeviceId !== t.openDeviceId ? (
                        <span className="block font-mono text-[11px] text-warn" title={`بسته شد از دستگاه ${t.closeDeviceId}، IP ${t.closeIp ?? "—"}`}>
                          close {shortDevice(t.closeDeviceId)}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </AdjustableTable>
      ) : (
        <p className="text-sm text-muted">هنوز معامله‌ای در این حساب انجام نشده است.</p>
      )}
    </section>
  );
}
