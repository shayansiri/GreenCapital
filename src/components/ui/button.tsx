import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "gold" | "mint";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary:
    "bg-[linear-gradient(180deg,color-mix(in_oklab,var(--brand)_78%,white),var(--brand))] text-brand-ink hover:brightness-110 shadow-[0_1px_0_rgb(255_255_255/0.3)_inset,0_10px_22px_-12px_var(--brand)]",
  secondary: "bg-surface text-ink border border-line-strong hover:border-brand hover:text-brand",
  ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
  danger: "bg-bad-soft text-bad border border-transparent hover:border-bad",
  gold: "bg-[linear-gradient(180deg,#ffe58a,#d39a16)] text-[#2a1c02] hover:brightness-105 shadow-[0_1px_0_rgb(255_255_255/0.5)_inset,0_10px_22px_-12px_rgb(211_154_22/0.8)]",
  mint: "bg-mint text-[#04130b] hover:brightness-105",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[0.8125rem] rounded-lg gap-1.5",
  md: "h-10 px-4 text-sm rounded-[10px] gap-2",
  lg: "h-12 px-6 text-base rounded-xl gap-2",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", extra?: string) {
  return cn(
    "inline-flex items-center justify-center font-semibold whitespace-nowrap transition duration-150",
    "disabled:opacity-55 disabled:pointer-events-none cursor-pointer select-none",
    variants[variant],
    sizes[size],
    extra,
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClass(variant, size, className)} {...props} />;
}
