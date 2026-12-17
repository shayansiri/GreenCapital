import { BRAND } from "@/config/business";

export const BLOG_LIMITS = {
  title: 120,
  slug: 100,
  excerpt: 300,
  body: 100_000,
  coverAlt: 150,
  category: 40,
  tags: 200,
  focusKeyword: 60,
  seoTitle: 90,
  metaDescription: 200,
} as const;

export const BLOG_PAGE_SIZE = 12;

export const TITLE_SUFFIX = ` | ${BRAND.name}`;

export function normalizeFa(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[‌‍‎‏]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export const words = (text: string) => normalizeFa(text).match(/[\p{L}\p{N}]+/gu) ?? [];

export function countPhrase(text: string, phrase: string): number {
  const p = words(phrase);
  if (!p.length) return 0;
  const t = words(text);
  let n = 0;
  for (let i = 0; i + p.length <= t.length; i++) {
    let hit = true;
    for (let j = 0; j < p.length; j++) {
      if (t[i + j] !== p[j]) {
        hit = false;
        break;
      }
    }
    if (hit) n++;
  }
  return n;
}

export const hasPhrase = (text: string, phrase: string) => countPhrase(text, phrase) > 0;

export function slugify(text: string): string {
  return normalizeFa(text)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export const SLUG_PATTERN = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;

export function splitTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[,،\n]/)
        .map((t) => t.trim().replace(/\s+/g, " "))
        .filter(Boolean),
    ),
  ].slice(0, 12);
}

export const postPath = (slug: string) => `/blog/${encodeURIComponent(slug)}`;
