"use client";

import { useActionState } from "react";
import { saveTradingSettingsAction } from "@/server/actions/admin";
import type { SymbolSettings } from "@/server/trading/settings";
import { GROUP_LABEL, TRADED_GROUPS } from "@/lib/trading/instruments";
import { faNum } from "@/lib/format";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";
import { AdjustableTable } from "@/components/ui/adjustable-table";

export type TradingSettingsRow = SymbolSettings & {
  bid: number | null;
  ask: number | null;
};


export function TradingSettingsForm({ rows }: { rows: TradingSettingsRow[] }) {
  const [state, action] = useActionState(saveTradingSettingsAction, {});
  return (
    <ActionForm action={action} className="grid min-w-0 grid-cols-1 gap-4">
      {TRADED_GROUPS.map((group) => {
        const list = rows.filter((r) => r.group === group);
        if (list.length === 0) return null;
        return (
          <section key={group} className="card min-w-0">
            <h2 className="border-b border-line px-5 py-3 font-semibold">{GROUP_LABEL[group]}</h2>
            <AdjustableTable id="trading-settings">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>نماد</th>
                    <th>Bid / Ask فعلی</th>
                    <th>اسپرد</th>
                    <th>کمیسیون هر لات (دلار)</th>
                    <th>تغییر اسپرد (Ask)</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <SymbolRow key={r.symbol} row={r} />
                  ))}
                </tbody>
              </table>
            </AdjustableTable>
          </section>
        );
      })}
      <div className="sticky bottom-3 z-10 grid gap-2 rounded-xl border border-line bg-surface/95 p-3 shadow-lg backdrop-blur">
        <FormAlert error={state.error} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs leading-6 text-muted">
            کمیسیون خالی یعنی مقدار پیش‌فرض. تغییر Ask مثبت اسپرد را بیشتر و منفی (مثلاً <span className="ltr font-mono">-0.5</span>) آن را کمتر از اسپرد منبع
            می‌کند؛ Ask هیچ‌وقت پایین‌تر از Bid نمی‌رود. صفر یعنی قیمت بدون تغییر از منبع.
          </p>
          <SubmitButton pendingText="در حال ذخیره…">ذخیره تغییرات</SubmitButton>
        </div>
      </div>
    </ActionForm>
  );
}

function SymbolRow({ row: r }: { row: TradingSettingsRow }) {
  const unit = r.unit === "pip" ? "پیپ" : "پوینت";
  const price = (n: number | null) => (n === null ? "—" : n.toFixed(r.digits));
  const spread = r.bid !== null && r.ask !== null ? (r.ask - r.bid) / r.pip : null;
  return (
    <tr>
      <td className="whitespace-nowrap">
        <span className="ltr font-mono font-semibold">{r.symbol}</span>
        <span className="ms-2 text-xs text-muted">{r.name}</span>
      </td>
      <td className="ltr whitespace-nowrap text-end font-mono text-xs">
        {price(r.bid)} / {price(r.ask)}
      </td>
      <td className="num whitespace-nowrap text-xs">
        {spread === null ? "—" : `${faNum(spread, 1)} ${unit}`}
        {r.askMarkupPips ? (
          <span className={r.askMarkupPips > 0 ? "block text-muted" : "block text-good"}>
            {r.askMarkupPips > 0 ? `${faNum(r.askMarkupPips, 2)} بیشتر از منبع` : `${faNum(-r.askMarkupPips, 2)} کمتر از منبع`}
          </span>
        ) : null}
      </td>
      <td className="min-w-36">
        <input
          name={`c:${r.symbol}`}
          aria-label={`کمیسیون هر لات ${r.symbol}`}
          defaultValue={r.commissionPerLot ?? ""}
          placeholder={`پیش‌فرض ${faNum(r.defaultCommission, 2)}`}
          dir="ltr"
          inputMode="decimal"
          autoComplete="off"
          className="field text-start"
        />
      </td>
      <td className="min-w-40">
        <div className="flex items-center gap-2">
          <input
            name={`m:${r.symbol}`}
            aria-label={`تغییر Ask ${r.symbol} (${unit})، منفی برای اسپرد کمتر`}
            defaultValue={r.askMarkupPips || ""}
            placeholder="۰"
            dir="ltr"
            inputMode="decimal"
            autoComplete="off"
            className="field text-start"
          />
          <span className="shrink-0 text-xs text-muted">{unit}</span>
        </div>
      </td>
    </tr>
  );
}
