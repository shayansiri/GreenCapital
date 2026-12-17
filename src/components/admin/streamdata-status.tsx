import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import { TIMEFRAMES, type Timeframe } from "@/lib/trading/candles";
import { faNum } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import type { StreamdataDetails } from "@/server/trading/feeds/streamdata";

const TF_LABEL: Record<Timeframe, string> = { "1m": "۱ دقیقه", "5m": "۵ دقیقه", "15m": "۱۵ دقیقه", "30m": "۳۰ دقیقه", "1h": "۱ ساعت", "4h": "۴ ساعت", "1D": "روزانه" };
const timeFmt = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" });
const dayFmt = new Intl.DateTimeFormat("fa-IR", { month: "short", day: "numeric", timeZone: "Asia/Tehran" });

function ago(t: number | null, now: number): string {
  if (!t) return "—";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${faNum(s)} ثانیه پیش`;
  if (s < 3600) return `${faNum(Math.floor(s / 60))} دقیقه پیش`;
  return `${faNum(Math.floor(s / 3600))} ساعت پیش`;
}

const LIVE: Record<StreamdataDetails["live"], { tone: "good" | "warn" | "bad"; label: string }> = {
  websocket: { tone: "good", label: "قیمت زنده از وب‌سوکت" },
  rest: { tone: "warn", label: "وب‌سوکت قطع؛ قیمت از REST" },
  down: { tone: "bad", label: "قیمتی دریافت نمی‌شود" },
};

export function StreamdataStatus({ details, simulated, now }: { details: StreamdataDetails | null; simulated: boolean; now: number }) {
  if (simulated) {
    return (
      <section className="card mb-5 p-5 text-sm leading-7">
        <h2 className="font-semibold">منبع قیمت استریم‌دیتا</h2>
        <p className="mt-1 text-muted">
          قیمت‌های پلتفرم شبیه‌سازی‌شده است (<span className="ltr font-mono">MARKET_FEED=simulated</span>)؛ استریم‌دیتا و منابع دیگر فقط با{" "}
          <span className="ltr font-mono">MARKET_FEED=live</span> استفاده می‌شوند.
        </p>
      </section>
    );
  }
  if (!details?.configured) {
    return (
      <section className="card mb-5 p-5 text-sm leading-7">
        <h2 className="font-semibold">منبع قیمت استریم‌دیتا</h2>
        <p className="mt-1 text-muted">
          کلید API استریم‌دیتا تنظیم نشده است. با گذاشتن <span className="ltr font-mono">STREAMDATA_API_KEY</span> در فایل <span className="ltr font-mono">.env</span> سرور و راه‌اندازی دوباره،
          قیمت زنده جفت‌ارزها و شاخص‌های داوجونز، نزدک و S&amp;P 500 از استریم‌دیتا گرفته می‌شود.
        </p>
      </section>
    );
  }
  const live = LIVE[details.live];
  let host = details.endpoint ?? "";
  try {
    host = details.endpoint ? new URL(details.endpoint).host : "";
  } catch {
  }
  return (
    <section className="card mb-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <h2 className="font-semibold">منبع قیمت استریم‌دیتا</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={live.tone}>{live.label}</Badge>
          {host ? <span className="ltr font-mono">{host}</span> : null}
        </div>
      </div>
      <div className="grid gap-2 px-5 py-3 text-sm leading-7">
        {details.error ? <p className="rounded-lg bg-bad-soft px-3 py-2 text-bad">{details.error.fa}</p> : null}
        <p className="text-muted">
          {details.symbols.length
            ? `${faNum(details.symbols.length)} نماد از ${faNum(details.planSymbols)} نماد پلن استفاده می‌شود؛ آخرین کندل هر تایم‌فریم هر دقیقه از REST گرفته می‌شود.`
            : "هنوز فهرست نمادهای پلن دریافت نشده است."}
          {details.missing.length ? (
            <>
              {" "}
              در پلن نیست (از منابع دیگر): <span className="ltr font-mono text-xs">{details.missing.join(", ")}</span>
            </>
          ) : null}
        </p>
      </div>
      {details.symbols.length ? (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>نماد</th>
                <th>Bid / Ask</th>
                {TIMEFRAMES.map((tf) => (
                  <th key={tf} className="whitespace-nowrap">
                    {TF_LABEL[tf]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {details.symbols.map((s) => {
                const digits = INSTRUMENT_MAP[s.symbol]?.digits ?? 5;
                const price = (n: number) => n.toFixed(digits);
                return (
                  <tr key={s.symbol}>
                    <td className="whitespace-nowrap">
                      <span className="ltr font-mono font-semibold">{s.symbol}</span>
                      {s.code !== s.symbol ? <span className="ltr block font-mono text-xs text-muted">{s.code}</span> : null}
                      {s.note ? <span className="block text-xs text-warn">{s.note}</span> : null}
                    </td>
                    <td className="whitespace-nowrap text-xs">
                      {s.bid != null && s.ask != null ? (
                        <span className="ltr block font-mono">
                          {price(s.bid)} / {price(s.ask)}
                        </span>
                      ) : (
                        "—"
                      )}
                      <span className="block text-muted">{ago(s.time, now)}</span>
                    </td>
                    {TIMEFRAMES.map((tf) => {
                      const c = s.candles[tf];
                      if (!c) return <td key={tf} className="text-xs text-muted">—</td>;
                      return (
                        <td key={tf} className="whitespace-nowrap text-xs" title={`O ${price(c.open)}  H ${price(c.high)}  L ${price(c.low)}  C ${price(c.close)}`}>
                          <span className="ltr block font-mono">{price(c.close)}</span>
                          <span className="block text-muted">{tf === "1D" ? dayFmt.format(c.time) : timeFmt.format(c.time)}</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
