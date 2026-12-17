import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
const missing = names.filter((name) => !existsSync(path.join(root, "node_modules", ...name.split("/"), "package.json")));

if (missing.length) {
  console.error(`\n  Missing packages: ${missing.join(", ")}`);
  console.error("  Run `npm install` in this folder, then start again.\n");
  process.exit(1);
}
