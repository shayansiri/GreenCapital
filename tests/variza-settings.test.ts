import { expect, it } from "vitest";
import { db } from "@/server/db";
import { siteSettings, users } from "@/server/db/schema";
import { getSiteSettings, saveSiteSettings } from "@/server/services/site-settings";

it("loads separately saved Variza settings and preserves them across a general settings update", async () => {
  const [admin] = await db.insert(users).values({
    name: "Admin", role: "admin", email: "admin@variza.test", passwordHash: "x",
  }).returning();
  const variza = { enabled: true, apiKeyEnc: null, secretEnc: null, markupPct: 12.5, expiresIn: "1h", card: "" };
  await db.insert(siteSettings).values({ key: "variza", value: JSON.stringify(variza) });
  expect((await getSiteSettings(db)).variza).toEqual(variza);
  await saveSiteSettings(db, admin.id, {
    autoPhase1: false, demo: false, paystarEnabled: false, gatewayId: "", signKey: "", tomanPerUsd: 85000,
  });
  expect(await getSiteSettings(db)).toMatchObject({ payments: { tomanPerUsd: 85000 }, variza });
});
