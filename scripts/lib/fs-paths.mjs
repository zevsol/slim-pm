import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PACKAGE_ROOT = path.resolve(__dirname, "../..");
export const RESOURCES_DIR = path.resolve(PACKAGE_ROOT, "resources");
const FALLBACK_VERSION = "0.1.0";

export function getPackageVersion() {
  try {
    const pkgPath = path.join(PACKAGE_ROOT, "package.json");
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      if (pkg && typeof pkg.version === "string" && pkg.version.trim()) {
        return pkg.version.trim();
      }
    }
  } catch {
    // Fall back when executed outside the npm package (e.g. copied skill dir).
  }
  return FALLBACK_VERSION;
}

// Atomic write in the same directory so system temp dirs are never touched.
export function writeFileAtomic(targetPath, content) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.tmp`);
  fs.mkdirSync(dir, { recursive: true });
  if (Buffer.isBuffer(content)) {
    fs.writeFileSync(tmpPath, content);
  } else {
    fs.writeFileSync(tmpPath, content, "utf8");
  }
  fs.renameSync(tmpPath, targetPath);
}

export function resolvePaths(flags) {
  const rootDir = flags.root ? path.resolve(String(flags.root)) : process.cwd();
  const dirArg = flags.dir ? String(flags.dir) : path.join("docs", "project");
  const projectDir = path.isAbsolute(dirArg) ? dirArg : path.resolve(rootDir, dirArg);
  return {
    rootDir,
    projectDir,
    tasksPath: path.join(projectDir, "tasks.json"),
    markmapPath: path.join(projectDir, "roadmap.markmap.md"),
    overviewPath: path.join(projectDir, "overview.md"),
    decisionsPath: path.join(projectDir, "decisions.md"),
    notesDir: path.join(projectDir, "notes")
  };
}

export function countFileLines(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  if (!raw) return 0;
  return raw.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

export function pathIsInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
