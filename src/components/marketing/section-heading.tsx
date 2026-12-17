import { cn } from "@/lib/cn";

export function SectionHeading({
  eyebrow,
  title,
  children,
  tone = "page",
  as: Title = "h2",
  className,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
  tone?: "page" | "stage";
  as?: "h1" | "h2";
  className?: string;
}) {
  return (
    <div className={cn("max-w-2xl", className)}>
      <p className={cn("eyebrow mb-3 inline-flex items-center gap-2", tone === "stage" ? "text-mint" : "text-brand")}>
        <span aria-hidden className={cn("h-px w-6", tone === "stage" ? "bg-mint/60" : "bg-brand/60")} />
        {eyebrow}
      </p>
      <Title className={cn("font-display leading-snug", Title === "h1" ? "text-4xl sm:text-5xl sm:leading-[1.25]" : "text-3xl sm:text-4xl")}>{title}</Title>
      {children ? <p className={cn("mt-4 leading-8", tone === "stage" ? "text-on-evergreen-muted" : "text-ink-2")}>{children}</p> : null}
    </div>
  );
}
