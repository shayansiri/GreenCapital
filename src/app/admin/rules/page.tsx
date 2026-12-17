import type { Metadata } from "next";
import { db } from "@/server/db";
import { getRuleSet, listRuleVersions } from "@/server/services/site-rules";
import { RulesEditor } from "@/components/admin/rules-editor";

export const metadata: Metadata = { title: "قوانین سایت" };

export default async function AdminRulesPage() {
  const [current, versions] = await Promise.all([getRuleSet(db), listRuleVersions(db, 10)]);
  const view = (r: typeof current) => ({ version: r.version, items: r.items, savedAt: r.savedAt ? +r.savedAt : null, savedBy: r.savedBy });
  return <RulesEditor current={view(current)} history={versions.map(view)} />;
}
