import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "sabzineh-test-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
process.env.UPLOAD_DIR = path.join(dir, "uploads");

const { db } = await import("@/server/db");
const { migrate } = await import("drizzle-orm/libsql/migrator");
await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, "../drizzle") });

const { siteSettings } = await import("@/server/db/schema");
await db.insert(siteSettings).values({ key: "delivery", value: JSON.stringify({ autoPhase1: false }) });
