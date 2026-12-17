"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/session";
import {
  AnnouncementFieldError,
  deleteAnnouncement,
  saveAnnouncement,
  setAnnouncementActive,
  type AnnouncementInput,
} from "@/server/services/announcements";
import { isDomainError } from "@/lib/errors";

export type AnnouncementResult = { ok: true } | { ok: false; error: string; field?: string };

async function run(fn: () => Promise<unknown>): Promise<AnnouncementResult> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AnnouncementFieldError) return { ok: false, error: e.message, field: e.field };
    if (isDomainError(e)) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/admin/announcements");
  return { ok: true };
}

export async function saveAnnouncementAction(input: AnnouncementInput): Promise<AnnouncementResult> {
  const admin = await requireAdmin();
  return run(() => saveAnnouncement(db, admin.id, input));
}

export async function setAnnouncementActiveAction(id: string, active: boolean): Promise<AnnouncementResult> {
  const admin = await requireAdmin();
  return run(() => setAnnouncementActive(db, admin.id, id, active));
}

export async function deleteAnnouncementAction(id: string): Promise<AnnouncementResult> {
  const admin = await requireAdmin();
  return run(() => deleteAnnouncement(db, admin.id, id));
}
