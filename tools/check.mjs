import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const scriptsDir = new URL("../scripts/", import.meta.url);
const libDir = new URL("lib/", scriptsDir);
const modules = readdirSync(libDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs"))
  .map((entry) => entry.name)
  .sort();

const files = [
  new URL("pm.mjs", scriptsDir),
  ...modules.map((name) => new URL(encodeURIComponent(name), libDir))
];
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", fileURLToPath(file)], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
