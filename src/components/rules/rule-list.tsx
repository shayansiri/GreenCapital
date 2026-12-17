import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { faNum } from "@/lib/format";
import { parseRuleText, type Rule, type RuleColor, type RuleItem } from "@/lib/site-rules";

const COLOR: Record<RuleColor, string> = {
  default: "text-ink-2",
  red: "text-bad",
  amber: "text-warn",
  green: "text-good",
  blue: "text-info",
};

export function RuleText({ text }: { text: string }) {
  return (
    <>
      {parseRuleText(text).map((s, i) => {
        let node: React.ReactNode = s.text;
        if (s.red) node = <span className="font-semibold text-bad">{node}</span>;
        if (s.mark) node = <mark className="rounded bg-gold-soft px-0.5 text-ink">{node}</mark>;
        if (s.bold) node = <strong className="font-bold">{node}</strong>;
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}

function ImportantTag() {
  return (
    <span className="me-1.5 inline-flex translate-y-[-1px] items-center gap-1 rounded-full bg-bad px-2 py-px align-middle text-[0.68rem] leading-5 font-bold text-white">
      <TriangleAlert className="size-3" aria-hidden />
      مهم
    </span>
  );
}

function RuleBody({ rule }: { rule: Rule }) {
  return (
    <span className={cn(COLOR[rule.color], rule.bold && "font-bold", rule.bold && rule.color === "default" && "text-ink")}>
      {rule.important ? <ImportantTag /> : null}
      <RuleText text={rule.text} />
    </span>
  );
}

export function RuleList({ items, variant = "page", className }: { items: RuleItem[]; variant?: "page" | "compact"; className?: string }) {
  let n = 0;
  const compact = variant === "compact";
  return (
    <div className={cn("grid", compact ? "gap-2 text-sm leading-7" : "gap-3 leading-8", className)}>
      {items.map((it, i) => {
        if (it.kind === "heading") {
          return compact ? (
            <h4 key={it.id} className={cn("text-xs font-bold text-muted", i > 0 && "mt-2")}>
              {it.text}
            </h4>
          ) : (
            <h3 key={it.id} className={cn("font-display text-lg text-ink", i > 0 && "mt-4")}>
              {it.text}
            </h3>
          );
        }
        n++;
        return (
          <div
            key={it.id}
            className={cn("flex gap-3", it.important && (compact ? "-mx-2 rounded-lg bg-bad-soft/70 px-2 py-1" : "-mx-3 rounded-xl bg-bad-soft/60 px-3 py-2 ring-1 ring-bad/20"))}
          >
            {compact ? (
              <span aria-hidden className={cn("mt-2.5 size-2 shrink-0 rounded-full", it.important ? "bg-bad" : "gem")} />
            ) : (
              <span
                className={cn(
                  "mt-1 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                  it.important ? "bg-bad text-white" : "bg-brand-soft text-brand",
                )}
              >
                {faNum(n)}
              </span>
            )}
            <p className="min-w-0">
              <RuleBody rule={it} />
            </p>
          </div>
        );
      })}
    </div>
  );
}
