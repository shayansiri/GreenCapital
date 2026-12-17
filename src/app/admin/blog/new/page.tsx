import type { Metadata } from "next";
import { db } from "@/server/db";
import { siteOrigin } from "@/server/request";
import { listPostsForAdmin } from "@/server/services/blog";
import { PageHeader } from "@/components/dashboard/page-header";
import { BlogEditor } from "@/components/admin/blog-editor";

export const metadata: Metadata = { title: "مقاله جدید" };

export default async function NewPostPage() {
  const [posts, origin] = await Promise.all([listPostsForAdmin(db), siteOrigin()]);
  return (
    <>
      <PageHeader title="مقاله جدید" description="بنویسید، چک‌لیست سئو را کنار متن دنبال کنید و وقتی آماده بود منتشر کنید." />
      <BlogEditor
        post={null}
        others={posts.map((p) => ({ title: p.title, focusKeyword: p.focusKeyword }))}
        categories={[...new Set(posts.map((p) => p.category).filter(Boolean))]}
        siteHost={new URL(origin).host}
      />
    </>
  );
}
