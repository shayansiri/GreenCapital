
export type Inline = { kind: "text"; text: string; bold?: boolean } | { kind: "link"; text: string; href: string; bold?: boolean };

export type Block =
  | { kind: "h1" | "h2" | "h3"; text: string; id: string; inline: Inline[] }
  | { kind: "p"; text: string; inline: Inline[] }
  | { kind: "quote"; lines: Inline[][]; text: string }
  | { kind: "ul" | "ol"; items: Inline[][]; texts: string[] }
  | { kind: "img"; src: string; alt: string; caption: string }
  | { kind: "hr" };

export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^\/(?!\/)/.test(h) || h.startsWith("#")) return h;
  if (/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(h)) return h;
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(h)) return h;
  return null;
}

export function safeImageSrc(src: string): string | null {
  const s = src.trim();
  if (/^\/api\/media\?id=[\w-]+$/.test(s)) return s;
  if (/^\/(?!\/)[^\s]*$/.test(s)) return s;
  if (/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(s)) return s;
  return null;
}

export function parseInline(src: string, bold = false): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ kind: "text", text: buf, ...(bold ? { bold } : {}) });
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    if (src.startsWith("**", i)) {
      const end = src.indexOf("**", i + 2);
      if (end > i + 2) {
        flush();
        out.push(...parseInline(src.slice(i + 2, end), true));
        i = end + 2;
        continue;
      }
    }
    if (src[i] === "[") {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(src.slice(i));
      const href = m ? safeHref(m[2]) : null;
      if (m && href) {
        flush();
        out.push({ kind: "link", text: m[1], href, ...(bold ? { bold } : {}) });
        i += m[0].length;
        continue;
      }
    }
    buf += src[i];
    i++;
  }
  flush();
  return out;
}

export const inlineText = (spans: Inline[]) => spans.map((s) => s.text).join("");

export function headingId(text: string): string {
  return (
    text
      .replace(/[‌]/g, " ")
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60) || "section"
  );
}

const IMAGE = /^!\[([^\]]*)\]\((\S+?)(?:\s+"([^"]*)")?\)$/;

export function parseArticle(body: string): Block[] {
  const blocks: Block[] = [];
  const ids = new Map<string, number>();
  const anchor = (text: string) => {
    const base = headingId(text);
    const n = (ids.get(base) ?? 0) + 1;
    ids.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const prev = blocks.at(-1);
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,3})\s+(.+)$/.exec(line))) {
      const kind = (["h1", "h2", "h3"] as const)[m[1].length - 1];
      const inline = parseInline(m[2].trim());
      const text = inlineText(inline);
      blocks.push({ kind, text, id: anchor(text), inline });
    } else if (/^(-{3,}|\*{3,})$/.test(line)) {
      blocks.push({ kind: "hr" });
    } else if ((m = IMAGE.exec(line)) && safeImageSrc(m[2])) {
      blocks.push({ kind: "img", src: safeImageSrc(m[2])!, alt: m[1].trim(), caption: (m[3] ?? "").trim() });
    } else if ((m = /^[-*•]\s+(.+)$/.exec(line))) {
      const item = parseInline(m[1]);
      if (prev?.kind === "ul") {
        prev.items.push(item);
        prev.texts.push(inlineText(item));
      } else blocks.push({ kind: "ul", items: [item], texts: [inlineText(item)] });
    } else if ((m = /^[0-9۰-۹]+[.)]\s+(.+)$/.exec(line))) {
      const item = parseInline(m[1]);
      if (prev?.kind === "ol") {
        prev.items.push(item);
        prev.texts.push(inlineText(item));
      } else blocks.push({ kind: "ol", items: [item], texts: [inlineText(item)] });
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      const spans = parseInline(m[1]);
      if (prev?.kind === "quote") {
        prev.lines.push(spans);
        prev.text += ` ${inlineText(spans)}`;
      } else blocks.push({ kind: "quote", lines: [spans], text: inlineText(spans) });
    } else {
      const inline = parseInline(line);
      blocks.push({ kind: "p", text: inlineText(inline), inline });
    }
  }
  return blocks;
}

export function articleText(blocks: Block[]): string {
  return blocks
    .map((b) => {
      switch (b.kind) {
        case "hr":
          return "";
        case "img":
          return b.caption;
        case "ul":
        case "ol":
          return b.texts.join("\n");
        default:
          return b.text;
      }
    })
    .filter(Boolean)
    .join("\n");
}

export function articleLinks(blocks: Block[]): string[] {
  const spans = blocks.flatMap((b) => ("inline" in b ? b.inline : b.kind === "quote" ? b.lines.flat() : b.kind === "ul" || b.kind === "ol" ? b.items.flat() : []));
  return spans.flatMap((s) => (s.kind === "link" ? [s.href] : []));
}

export function mediaIdsIn(body: string): string[] {
  return [...body.matchAll(/\/api\/media\?id=([\w-]+)/g)].map((m) => m[1]);
}

export function countWords(text: string): number {
  return (text.replace(/‌/g, "").match(/[\p{L}\p{N}]+/gu) ?? []).length;
}

export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 200));
