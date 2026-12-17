import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import type { FraudSeverity, FraudStatus } from "@/server/db/schema";
import { FRAUD_KIND_LABEL, FRAUD_SEVERITY_LABEL, FRAUD_STATUS_LABEL, type AlertView } from "@/server/services/fraud";
import { Badge } from "@/components/ui/badge";
import { faDateTime, faNum, money } from "@/lib/format";
import { PHASE_LABEL } from "@/lib/labels";
import { shortDevice, type DeviceKind } from "@/lib/device";
import { DeviceKindTag } from "./device-kind";
import type { Tone } from "@/lib/labels";
import type { Phase } from "@/server/db/schema";
import { FraudReview } from "./fraud-review";

export const SEVERITY_TONE: Record<FraudSeverity, Tone> = { high: "bad", medium: "warn", low: "neutral" };
const STATUS_TONE: Record<FraudStatus, Tone> = { new: "info", confirmed: "bad", dismissed: "neutral" };

type UserCount = { userId: string; count: number; lastSeen: number; kinds?: DeviceKind[] };
type TradeSide = { login: string | null; side: "buy" | "sell"; volume: number; openTime: number; net: number | null };

const side = (s: "buy" | "sell") => (s === "buy" ? <span className="text-good">خرید</span> : <span className="text-bad">فروش</span>);
const net = (cents: number | null | undefined) =>
  cents == null ? "—" : <span className={cents >= 0 ? "text-good" : "text-bad"}>{money(cents)}</span>;
const Mono = ({ children }: { children: React.ReactNode }) => (
  <span dir="ltr" className="font-mono text-xs">
    {children}
  </span>
);

function UsersSeen({ list, names }: { list: UserCount[]; names: Map<string, string> }) {
  const kinds = list.some((u) => u.kinds?.length);
  return (
    <table className="data-table text-[13px]">
      <thead>
        <tr>
          <th>کاربر</th>
          {kinds ? <th>نوع دستگاه</th> : null}
          <th>دفعات</th>
          <th>آخرین بار</th>
        </tr>
      </thead>
      <tbody>
        {list.map((u) => (
          <tr key={u.userId}>
            <td>
              <Link href={`/admin/users/${u.userId}`} className="font-semibold hover:text-brand">
                {names.get(u.userId) ?? "کاربر"}
              </Link>
            </td>
            {kinds ? (
              <td className="text-xs">
                {u.kinds?.length ? (
                  <span className="grid gap-0.5">
                    {u.kinds.map((k) => (
                      <DeviceKindTag key={k} kind={k} />
                    ))}
                  </span>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </td>
            ) : null}
            <td className="num">{faNum(u.count)}</td>
            <td className="text-xs whitespace-nowrap text-muted">{u.lastSeen ? faDateTime(u.lastSeen) : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Evidence({ alert, names }: { alert: AlertView; names: Map<string, string> }) {
  const e = alert.evidence as Record<string, never>;
  switch (alert.kind) {
    case "shared_device":
    case "shared_fingerprint":
    case "shared_hardware":
    case "shared_ip":
    case "shared_card":
      return (
        <div className="grid gap-2">
          <p className="text-sm text-ink-2">
            {alert.kind === "shared_device" ? (
              <>
                شناسه مرورگر و دستگاه: <Mono>{e.device}</Mono>
              </>
            ) : alert.kind === "shared_fingerprint" ? (
              <>
                اثر انگشت دستگاه: <Mono>{e.fingerprint}</Mono>
                {(e.commonIps as string[]).length ? (
                  <>
                    {" "}
                    · IP مشترک: <Mono>{(e.commonIps as string[]).join("، ")}</Mono>
                  </>
                ) : null}
              </>
            ) : alert.kind === "shared_hardware" ? (
              <>
                شناسه سخت‌افزار (در همه مرورگرهای یک دستگاه): <Mono>{e.hardware}</Mono>
                {(e.commonIps as string[]).length ? (
                  <>
                    {" "}
                    · IP مشترک: <Mono>{(e.commonIps as string[]).join("، ")}</Mono>
                  </>
                ) : null}
              </>
            ) : alert.kind === "shared_ip" ? (
              <>
                IP: <Mono>{e.ip}</Mono>
              </>
            ) : (
              <>
                کارت: <Mono>{e.card}</Mono>
              </>
            )}
          </p>
          <UsersSeen list={e.users} names={names} />
        </div>
      );
    case "shared_phone":
      return (
        <p className="text-sm text-ink-2">
          شماره موبایل: <Mono>{e.phone}</Mono>
        </p>
      );
    case "shared_payout":
      return (
        <div className="grid gap-2">
          <p className="text-sm text-ink-2">
            مقصد برداشت: <Mono>{e.address}</Mono>
          </p>
          <ul className="flex flex-wrap gap-2 text-xs">
            {(e.tickets as { userId: string; number: number }[]).map((t) => (
              <li key={t.number} className="rounded-full bg-surface-2 px-2.5 py-1">
                تیکت {faNum(t.number)} · {names.get(t.userId) ?? "کاربر"}
              </li>
            ))}
          </ul>
        </div>
      );
    case "hedging":
      return (
        <table className="data-table text-[13px]">
          <thead>
            <tr>
              <th>نماد</th>
              <th>فاصله</th>
              <th>حساب اول</th>
              <th>حساب دوم</th>
            </tr>
          </thead>
          <tbody>
            {(e.matches as { symbol: string; gapSeconds: number; a: TradeSide; b: TradeSide }[]).map((m, i) => (
              <tr key={i}>
                <td>
                  <Mono>{m.symbol}</Mono>
                </td>
                <td className="num whitespace-nowrap">{faNum(m.gapSeconds)} ثانیه</td>
                {[m.a, m.b].map((t, j) => (
                  <td key={j} className="text-xs whitespace-nowrap">
                    <Mono>#{t.login}</Mono> · {side(t.side)} <Mono>{t.volume}</Mono> لات · {faDateTime(t.openTime)} · {net(t.net)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "account_passing":
      return (
        <div className="grid gap-2">
          <p className="text-sm text-ink-2">
            {faNum(e.foreign)} از {faNum(e.total)} معامله از دستگاه‌های زیر باز شده که صاحب حساب با آن‌ها وارد سایت نشده است
            {e.platformLogins ? `؛ ${faNum(e.platformLogins)} ورود به پلتفرم با رمز حساب از دستگاه ناآشنا` : ""}.
          </p>
          <table className="data-table text-[13px]">
            <thead>
              <tr>
                <th>دستگاه</th>
                <th>IP</th>
                <th>نوع دستگاه</th>
                <th>مرورگر</th>
                <th>معامله</th>
                <th>کاربران دیگرِ این دستگاه</th>
              </tr>
            </thead>
            <tbody>
              {(e.devices as { device: string | null; fingerprint: string | null; ip: string | null; browser: string; kind?: DeviceKind; trades: number; users: string[] }[]).map((x, i) => (
                <tr key={i}>
                  <td className="text-end" dir="ltr">
                    <span className="grid font-mono text-[11px]">
                      {x.device ? <span>ID {shortDevice(x.device)}</span> : null}
                      {x.fingerprint ? <span className="text-muted">FP {shortDevice(x.fingerprint)}</span> : null}
                      {!x.device && !x.fingerprint ? "—" : null}
                    </span>
                  </td>
                  <td className="text-end font-mono text-xs" dir="ltr">
                    {x.ip ?? "—"}
                  </td>
                  <td className="text-xs">
                    <DeviceKindTag kind={x.kind} />
                  </td>
                  <td className="text-xs">{x.browser}</td>
                  <td className="num">{faNum(x.trades)}</td>
                  <td className="text-xs">
                    {x.users.length
                      ? x.users.map((u, k) => (
                          <span key={u}>
                            {k ? "، " : ""}
                            <Link href={`/admin/users/${u}`} className="font-semibold text-bad hover:underline">
                              {names.get(u) ?? "کاربر"}
                            </Link>
                          </span>
                        ))
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "profit_concentration": {
      const top = e.top as { symbol: string; side: "buy" | "sell"; volume: number; openTime: number; net: number };
      return (
        <p className="text-sm leading-7 text-ink-2">
          سود خالص حساب {net(e.totalNetCents)} از {faNum(e.trades)} معامله؛ بزرگ‌ترین معامله: <Mono>{top.symbol}</Mono> {side(top.side)}{" "}
          <Mono>{top.volume}</Mono> لات در {faDateTime(top.openTime)} با {net(top.net)} ({faNum(Math.round((e.share as number) * 100))}٪ کل سود).
        </p>
      );
    }
    case "short_trades":
      return (
        <div className="grid gap-2">
          <p className="text-sm text-ink-2">
            {faNum(e.count)} معامله کوتاه با {faNum(Math.round((e.winRate as number) * 100))}٪ برد؛ سود این معاملات {net(e.shortNetCents)} از سود خالص کل {net(e.totalNetCents)}.
          </p>
          <ul className="flex flex-wrap gap-2 text-xs">
            {(e.examples as { symbol: string; side: "buy" | "sell"; volume: number; seconds: number; net: number }[]).map((x, i) => (
              <li key={i} className="rounded-full bg-surface-2 px-2.5 py-1">
                <Mono>{x.symbol}</Mono> {side(x.side)} · {faNum(x.seconds)} ثانیه · {net(x.net)}
              </li>
            ))}
          </ul>
        </div>
      );
    case "bot": {
      const regular = e.regular as { trades: number; meanSeconds: number; variation: number } | null;
      return (
        <div className="grid gap-1 text-sm text-ink-2">
          {e.scripted ? (
            <p>
              {faNum(e.scripted)} معامله از برنامه‌ای غیر از مرورگر:{" "}
              {(e.userAgents as string[]).map((ua) => (
                <Mono key={ua}>{ua} </Mono>
              ))}
            </p>
          ) : null}
          {e.automated ? <p>{faNum(e.automated)} معامله از مرورگری که با ابزار اتوماسیون (navigator.webdriver) کنترل می‌شد.</p> : null}
          {regular ? (
            <p>
              {faNum(regular.trades)} معامله با فاصله میانگین {faNum(regular.meanSeconds)} ثانیه و تغییرات فقط {faNum(Math.round(regular.variation * 100))}٪.
            </p>
          ) : null}
        </div>
      );
    }
  }
}

export function FraudAlertCard({ alert }: { alert: AlertView }) {
  const names = new Map(alert.users.map((u) => [u.id, u.name]));
  return (
    <article className="card grid gap-3 p-4 sm:p-5" aria-labelledby={`alert-${alert.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <ShieldAlert className={alert.severity === "high" ? "size-4 text-bad" : alert.severity === "medium" ? "size-4 text-warn" : "size-4 text-muted"} aria-hidden />
        <Badge tone={SEVERITY_TONE[alert.severity]}>شدت {FRAUD_SEVERITY_LABEL[alert.severity]}</Badge>
        <span className="text-xs font-semibold text-ink-2">{FRAUD_KIND_LABEL[alert.kind]}</span>
        <Badge tone={STATUS_TONE[alert.status]} className="ms-auto">
          {FRAUD_STATUS_LABEL[alert.status]}
        </Badge>
      </div>
      <h3 id={`alert-${alert.id}`} className="font-semibold leading-7">
        {alert.title}
      </h3>
      <div className="flex flex-wrap gap-2 text-xs">
        {alert.users.map((u) => (
          <Link key={u.id} href={`/admin/users/${u.id}`} className="rounded-full border border-line px-2.5 py-1 hover:border-brand hover:text-brand">
            {u.name} <span dir="ltr" className="text-muted">{u.email}</span>
          </Link>
        ))}
        {alert.accounts.map((a) => (
          <Link key={a.id} href={`/admin/accounts/${a.id}`} className="rounded-full bg-surface-2 px-2.5 py-1 hover:text-brand">
            حساب <span dir="ltr" className="font-mono">#{a.login ?? "—"}</span> · {PHASE_LABEL[a.phase as Phase]}
          </Link>
        ))}
      </div>
      <details open={alert.status === "new"} className="group rounded-xl border border-line">
        <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-ink-2">مدرک‌ها</summary>
        <div className="table-wrap border-t border-line p-3">
          <Evidence alert={alert} names={names} />
        </div>
      </details>
      <p className="text-xs text-muted">
        اولین بار {faDateTime(alert.firstSeenAt)} · آخرین بررسی {faDateTime(alert.lastSeenAt)}
        {alert.reviewedAt ? ` · بررسی ادمین ${faDateTime(alert.reviewedAt)}` : ""}
      </p>
      <FraudReview alertId={alert.id} status={alert.status} note={alert.note} />
    </article>
  );
}
