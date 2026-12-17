import { migrateDatabase } from "../src/server/db/migrate";

await migrateDatabase();
console.log("✓ Database migrated");
