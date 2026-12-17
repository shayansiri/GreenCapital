"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/session";
import { RuleItemError, saveRuleSet } from "@/server/services/site-rules";
import { isDomainError } from "@/lib/errors";

export type SaveRulesResult = { ok: true; version: string } | { ok: false; error: string; index: number | null };

export async function saveRulesAction(items: unknown): Promise<SaveRulesResult> {
  const admin = await requireAdmin();
  try {
    const saved = await saveRuleSet(db, admin.id, items);
    for (const path of ["/rules", "/rules/target", "/terms", "/dashboard/new-challenge", "/admin/rules"]) revalidatePath(path);
    return { ok: true, version: saved.version };
  } catch (e) {
    if (e instanceof RuleItemError) return { ok: false, error: e.message, index: e.index };
    if (isDomainError(e)) return { ok: false, error: e.message, index: null };
    throw e;
  }
}
