import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PACKAGE_ROOT = path.resolve(__dirname, "../..");
export const RESOURCES_DIR = path.resolve(PACKAGE_ROOT, "resources");
const FALLBACK_VERSION = "0.1.0";
const WINDOWS_RENAME_RETRY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const WINDOWS_RENAME_RETRIES = 3;
const renameDelay = new Int32Array(new SharedArrayBuffer(4));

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

function renameWithRetry(tmpPath, targetPath) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(tmpPath, targetPath);
      return;
    } catch (error) {
      if (process.platform !== "win32" || !WINDOWS_RENAME_RETRY_CODES.has(error?.code) || attempt >= WINDOWS_RENAME_RETRIES) {
        throw error;
      }
      Atomics.wait(renameDelay, 0, 0, 10 * (attempt + 1));
    }
  }
}

// Keep the temporary file on the same filesystem as the destination.
export function writeFileAtomic(targetPath, content) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${randomUUID()}.tmp`);
  fs.mkdirSync(dir, { recursive: true });
  let fd = fs.openSync(tmpPath, "wx");
  try {
    if (Buffer.isBuffer(content)) {
      fs.writeFileSync(fd, content);
    } else {
      fs.writeFileSync(fd, content, "utf8");
    }
    const writtenFd = fd;
    fd = undefined;
    fs.closeSync(writtenFd);
    renameWithRetry(tmpPath, targetPath);
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* Preserve the write error. */ }
    }
    try { fs.unlinkSync(tmpPath); } catch { /* Preserve the original failure. */ }
    throw error;
  }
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
    notesDir: path.join(projectDir, "notes"),
    reportsDir: path.join(projectDir, "reports")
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
