import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { siteOrigin } from "@/server/request";
import { listPostsForAdmin } from "@/server/services/blog";
import { PageHeader } from "@/components/dashboard/page-header";
import { Notice } from "@/components/ui/notice";
import { BlogEditor } from "@/components/admin/blog-editor";
import { mediaUrl } from "@/lib/announcements";

export const metadata: Metadata = { title: "ویرایش مقاله" };

export default async function EditPostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const [{ id }, { saved }] = await Promise.all([params, searchParams]);
  const [posts, origin] = await Promise.all([listPostsForAdmin(db), siteOrigin()]);
  const post = posts.find((p) => p.id === id);
  if (!post) notFound();
  return (
    <>
      <PageHeader title="ویرایش مقاله" description={post.title} />
      {saved ? <Notice>{saved === "published" ? "مقاله ذخیره شد و در بلاگ منتشر است." : "مقاله به‌صورت پیش‌نویس ذخیره شد."}</Notice> : null}
      <BlogEditor
        key={post.updatedAt.getTime()}
        post={{ ...post, coverUrl: post.coverMediaId ? mediaUrl(post.coverMediaId) : null }}
        others={posts.filter((p) => p.id !== post.id).map((p) => ({ title: p.title, focusKeyword: p.focusKeyword }))}
        categories={[...new Set(posts.map((p) => p.category).filter(Boolean))]}
        siteHost={new URL(origin).host}
      />
    </>
  );
}
