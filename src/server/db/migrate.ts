import path from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { db } from ".";

export async function migrateDatabase(): Promise<void> {
  const migrationsFolder = path.resolve(/*turbopackIgnore: true*/ "drizzle");
  for (let attempt = 1; ; attempt++) {
    try {
      await migrate(db, { migrationsFolder });
      return;
    } catch (e) {
      if (attempt >= 5) throw e;
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 1500));
    }
  }
}
