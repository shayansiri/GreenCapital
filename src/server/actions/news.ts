"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/session";
import { deleteNews, saveNews } from "@/server/services/news";
import { isDomainError } from "@/lib/errors";

export type NewsActionResult = { ok: true } | { ok: false; error: string };

function refresh() {
  revalidatePath("/admin/news");
  revalidatePath("/admin", "layout");
}

export async function saveNewsAction(input: { id?: string | null; day: string; time: string; currency: string; title: string }): Promise<NewsActionResult> {
  const admin = await requireAdmin();
  try {
    await saveNews(db, admin.id, { day: input.day, time: input.time, currency: input.currency, title: input.title }, input.id || null);
  } catch (e) {
    if (isDomainError(e)) return { ok: false, error: e.message };
    throw e;
  }
  refresh();
  return { ok: true };
}

export async function deleteNewsAction(id: string): Promise<NewsActionResult> {
  const admin = await requireAdmin();
  try {
    await deleteNews(db, admin.id, id);
  } catch (e) {
    if (isDomainError(e)) return { ok: false, error: e.message };
    throw e;
  }
  refresh();
  return { ok: true };
}
