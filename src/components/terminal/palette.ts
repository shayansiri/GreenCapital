import type { ChartPalette } from "./chart/engine";

export function readPalette(): ChartPalette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    axis: v("--muted", "#687f71"),
    grid: v("--line", "#d3dfd4"),
    text: v("--ink", "#0c2318"),
    surface: v("--surface", "#fcfdfb"),
    accent: v("--brand", "#14704a"),
    gain: v("--good", "#16794a"),
    loss: v("--bad", "#b3261e"),
    line: v("--ink-2", "#3d5849"),
    candleUp: v("--good", "#16794a"),
    candleDown: v("--bad", "#b3261e"),
  };
}

export function onThemeChange(cb: () => void): () => void {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  return () => {
    mo.disconnect();
    mq.removeEventListener("change", cb);
  };
}
