import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
const N = Number(process.env.N ?? 300);
const OUT = process.env.OUT!;
const { db } = await import("../../src/server/db");
const { migrateDatabase } = await import("../../src/server/db/migrate");
await migrateDatabase();
const { plans, sessions, users } = await import("../../src/server/db/schema");
const { purchaseChallenge } = await import("../../src/server/services/orders");
const { assignCredentials } = await import("../../src/server/services/accounts");
const [admin] = await db.insert(users).values({ name: "admin", email: "admin@load.test", passwordHash: "x", role: "admin" }).returning();
const [plan] = await db
  .insert(plans)
  .values({ name: "چالش ۱۰۰ هزار دلاری", accountSize: 100_000, priceCents: 49_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80 })
  .returning();
const out: { token: string; accountId: string }[] = [];
for (let i = 0; i < N; i++) {
  const [u] = await db.insert(users).values({ name: `معامله‌گر ${i}`, email: `t${i}@load.test`, passwordHash: "x" }).returning();
  const { account } = await purchaseChallenge(db, { userId: u.id, planId: plan.id, acceptTerms: true, paymentMethod: "usdt_trc20" }, { deliver: "manual" });
  await assignCredentials(db, { accountId: account.id, adminId: admin.id, login: String(70_000_000 + i), password: "pw-1234", server: "GreenCapital-Live" });
  const token = `load-${i}`;
  await db.insert(sessions).values({ id: createHash("sha256").update(token).digest("hex"), userId: u.id, expiresAt: new Date(Date.now() + 86400e3 * 7) });
  out.push({ token, accountId: account.id });
}
writeFileSync(OUT, JSON.stringify(out));
console.log(`seeded ${out.length} traders`);
