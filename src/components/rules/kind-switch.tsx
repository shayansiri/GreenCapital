import Link from "next/link";
import { cn } from "@/lib/cn";
import { NewBadge } from "@/components/ui/new-badge";

export function RulesKindSwitch({ current }: { current: "challenge" | "target" }) {
  const tabs = [
    { kind: "challenge", href: "/rules", label: "چالش دو فازی" },
    { kind: "target", href: "/rules/target", label: "چالش هدف" },
  ] as const;
  return (
    <nav aria-label="قوانین کدام چالش" className="glass-dark inline-flex w-fit gap-1 rounded-2xl p-1">
      {tabs.map((t) => {
        const on = t.kind === current;
        return (
          <Link
            key={t.kind}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition",
              on ? "bg-white/12 text-on-evergreen shadow-[0_1px_0_rgb(255_255_255/0.12)_inset]" : "text-on-evergreen-muted hover:bg-white/6 hover:text-on-evergreen",
            )}
          >
            {t.label}
            {t.kind === "target" ? <NewBadge /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
