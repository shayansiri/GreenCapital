import { desc, eq, like, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { ruleSets, users } from "@/server/db/schema";
import { TERMS_VERSION } from "@/config/business";
import { DomainError } from "@/lib/errors";
import { dayKeyToJalali } from "@/lib/jalali";
import { tehranDayKey } from "@/lib/announcements";
import { DEFAULT_RULE_ITEMS, checkRuleItems, sameRules, type RuleItem } from "@/lib/site-rules";
import { logActivity } from "./activity";

export type RuleSet = {
  version: string;
  items: RuleItem[];
  savedAt: Date | null;
  savedBy: string | null;
};

export class RuleItemError extends DomainError {
  constructor(
    message: string,
    readonly index: number | null,
  ) {
    super(message);
  }
}

const BUILT_IN: RuleSet = { version: TERMS_VERSION, items: DEFAULT_RULE_ITEMS, savedAt: null, savedBy: null };

function parseItems(json: string): RuleItem[] | null {
  try {
    const r = checkRuleItems(JSON.parse(json));
    return r.ok ? r.items : null;
  } catch {
    return null;
  }
}

export async function getRuleSet(ex: Executor): Promise<RuleSet> {
  const rows = await ex
    .select({ version: ruleSets.version, items: ruleSets.items, createdAt: ruleSets.createdAt, by: users.name })
    .from(ruleSets)
    .leftJoin(users, eq(users.id, ruleSets.createdBy))
    .orderBy(desc(ruleSets.createdAt), desc(sql`"rule_sets"."rowid"`))
    .limit(1);
  const row = rows[0];
  const items = row ? parseItems(row.items) : null;
  return row && items ? { version: row.version, items, savedAt: row.createdAt, savedBy: row.by } : BUILT_IN;
}

export async function listRuleVersions(ex: Executor, limit = 10): Promise<RuleSet[]> {
  const rows = await ex
    .select({ version: ruleSets.version, items: ruleSets.items, createdAt: ruleSets.createdAt, by: users.name })
    .from(ruleSets)
    .leftJoin(users, eq(users.id, ruleSets.createdBy))
    .orderBy(desc(ruleSets.createdAt), desc(sql`"rule_sets"."rowid"`))
    .limit(limit);
  return rows.flatMap((r) => {
    const items = parseItems(r.items);
    return items ? [{ version: r.version, items, savedAt: r.createdAt, savedBy: r.by }] : [];
  });
}

async function nextVersion(ex: Executor, taken: string[]): Promise<string> {
  const [jy, jm, jd] = dayKeyToJalali(tehranDayKey());
  const base = `${jy}-${String(jm).padStart(2, "0")}-${String(jd).padStart(2, "0")}`;
  const used = new Set([...taken, ...(await ex.select({ v: ruleSets.version }).from(ruleSets).where(like(ruleSets.version, `${base}%`))).map((r) => r.v)]);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}.${n}`)) return `${base}.${n}`;
}

export async function saveRuleSet(ex: Executor, adminId: string, input: unknown): Promise<RuleSet> {
  const checked = checkRuleItems(input);
  if (!checked.ok) throw new RuleItemError(checked.error, checked.index);
  const current = await getRuleSet(ex);
  if (sameRules(current.items, checked.items)) throw new DomainError("قوانین تغییری نکرده است.");
  const version = await nextVersion(ex, [current.version, TERMS_VERSION]);
  const [row] = await ex.insert(ruleSets).values({ version, items: JSON.stringify(checked.items), createdBy: adminId }).returning();
  const rules = checked.items.filter((it) => it.kind === "rule").length;
  await logActivity(ex, { actorId: adminId, action: "rules.saved", entityType: "rule_set", entityId: row.id, summary: `قوانین سایت، نسخه ${version} (${rules} قانون)` });
  return { version, items: checked.items, savedAt: row.createdAt, savedBy: null };
}
