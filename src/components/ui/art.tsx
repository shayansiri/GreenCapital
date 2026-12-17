import Image, { type StaticImageData } from "next/image";
import { cn } from "@/lib/cn";

export function ThemeArt({ light, dark, className, sizes }: { light: StaticImageData; dark: StaticImageData; className?: string; sizes: string }) {
  return (
    <>
      <Image src={light} alt="" sizes={sizes} className={cn("art-light h-auto w-full select-none", className)} draggable={false} />
      <Image src={dark} alt="" sizes={sizes} className={cn("art-dark h-auto w-full select-none", className)} draggable={false} />
    </>
  );
}

export function StageArt({ src, className, sizes }: { src: StaticImageData; className?: string; sizes: string }) {
  return <Image src={src} alt="" sizes={sizes} className={cn("h-auto w-full select-none", className)} draggable={false} />;
}

export function Float({
  children,
  className,
  duration = 7,
  delay = 0,
  rotate = 0,
  blend,
}: {
  children: React.ReactNode;
  className?: string;
  duration?: number;
  delay?: number;
  rotate?: number;
  blend?: "theme" | "screen";
}) {
  return (
    <div
      aria-hidden
      className={cn("animate-float pointer-events-none", blend === "theme" && "art-blend", blend === "screen" && "mix-blend-screen", className)}
      style={{ "--float-duration": `${duration}s`, "--float-delay": `${delay}s`, "--float-rotate": `${rotate}deg` } as React.CSSProperties}
    >
      {children}
    </div>
  );
}
