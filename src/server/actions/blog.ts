"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/session";
import { deletePost, savePost } from "@/server/services/blog";
import { postPath } from "@/lib/blog";
import { guard, str, type ActionState } from "./state";

export async function savePostAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const id = str(fd, "id") || null;
  let saved: { id: string; slug: string; status: string } | null = null;
  const result = await guard(async () => {
    saved = await savePost(db, admin.id, id, {
      title: str(fd, "title"),
      slug: str(fd, "slug"),
      excerpt: str(fd, "excerpt"),
      body: str(fd, "body"),
      coverMediaId: str(fd, "coverMediaId") || null,
      coverAlt: str(fd, "coverAlt"),
      category: str(fd, "category"),
      tags: str(fd, "tags"),
      focusKeyword: str(fd, "focusKeyword"),
      seoTitle: str(fd, "seoTitle"),
      metaDescription: str(fd, "metaDescription"),
      status: str(fd, "status") === "published" ? "published" : "draft",
      publishedAt: null,
    });
  });
  if (result.error || !saved) return result;
  const post = saved as { id: string; slug: string; status: string };
  revalidatePath("/blog");
  revalidatePath(postPath(post.slug));
  revalidatePath("/sitemap.xml");
  redirect(`/admin/blog/${post.id}?saved=${post.status}`);
}

export async function deletePostAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => deletePost(db, admin.id, str(fd, "id")));
  if (result.error) return result;
  revalidatePath("/blog");
  redirect("/admin/blog?deleted=1");
}
