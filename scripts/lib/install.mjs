import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { VALID_INSTALL_TARGETS } from "./util.mjs";
import { PACKAGE_ROOT, getPackageVersion, pathIsInside, writeFileAtomic } from "./fs-paths.mjs";
import { formatCursorRuleHeader, injectSkillMetadataVersion } from "./skill-meta.mjs";

export function normalizeInstallRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Invalid install request.");
  }
  if (!Array.isArray(body.targets) || body.targets.length === 0) {
    throw new Error("Select at least one install target.");
  }
  if (body.global !== undefined && typeof body.global !== "boolean") {
    throw new Error("Install scope must be project or global.");
  }
  if (body.force !== undefined && typeof body.force !== "boolean") {
    throw new Error("Force must be a boolean.");
  }
  const targets = [];
  for (const raw of body.targets) {
    const target = String(raw || "").trim().toLowerCase();
    if (!VALID_INSTALL_TARGETS.includes(target)) {
      throw new Error(`Invalid install target "${target}". Allowed: ${VALID_INSTALL_TARGETS.join(", ")}`);
    }
    if (!targets.includes(target)) targets.push(target);
  }
  if (body.global === true && targets.includes("cursor")) {
    throw new Error('Cursor install is project-scoped; remove "cursor" or choose project scope.');
  }
  return {
    target: targets.join(","),
    global: body.global === true,
    force: body.force === true
  };
}

function parseSkillMarkdown(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!match) {
    return {
      description: "Zero-dependency, local-first AI project management & doc-guard skill.",
      body: raw.trimStart()
    };
  }
  const frontmatter = match[1];
  const body = match[2].trimStart();
  const descMatch = /^description:\s*(.+)$/m.exec(frontmatter);
  const description = descMatch
    ? descMatch[1].trim().replace(/^["']|["']$/g, "")
    : "Zero-dependency, local-first AI project management & doc-guard skill.";
  return { description, body };
}

function normalizeSkillCommands(text) {
  return text
    .replace(/node <skill-dir>\/scripts\/pm\.mjs/g, "slim-pm")
    .replace(/^> If installed via npm, you can also invoke any command as `npx slim-pm <cmd>`\.\r?\n/gm, "");
}

function renderThinSkill(skillRaw, version) {
  return injectSkillMetadataVersion(normalizeSkillCommands(skillRaw), version).trimEnd() + "\n";
}

function renderCursorRule(skillRaw, version) {
  const { description, body } = parseSkillMarkdown(skillRaw);
  const normalizedBody = normalizeSkillCommands(body);
  return (
    `---\n` +
    `description: ${description}\n` +
    `alwaysApply: false\n` +
    `---\n\n` +
    `${formatCursorRuleHeader(version)}\n\n` +
    normalizedBody.trimEnd() +
    `\n`
  );
}

function parseInstallTargets(rawTarget) {
  if (!rawTarget || String(rawTarget).trim().toLowerCase() === "auto") {
    return ["auto"];
  }
  const tokens = String(rawTarget)
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    return ["auto"];
  }
  const expanded = [];
  for (const token of tokens) {
    if (token === "all") {
      expanded.push(...VALID_INSTALL_TARGETS);
    } else if (token === "auto" || VALID_INSTALL_TARGETS.includes(token)) {
      expanded.push(token);
    } else {
      throw new Error(`Invalid install target "${token}". Allowed: auto, agents, claude, cursor, all`);
    }
  }
  const unique = Array.from(new Set(expanded));
  if (unique.includes("auto") && unique.length > 1) {
    throw new Error('Cannot combine "auto" with explicit install targets.');
  }
  return unique;
}

async function resolveAutoTargets(baseDir, isGlobal) {
  const detected = [];
  if (fs.existsSync(path.join(baseDir, ".agents"))) detected.push("agents");
  if (fs.existsSync(path.join(baseDir, ".claude"))) detected.push("claude");
  if (!isGlobal && fs.existsSync(path.join(baseDir, ".cursor"))) detected.push("cursor");
  if (detected.length > 0) {
    return detected;
  }

  if (process.stdin.isTTY && process.stdout.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const optionsText = isGlobal
        ? "1) agents (~/.agents/skills/slim-pm) [default], 2) claude (~/.claude/skills/slim-pm), 3) all"
        : "1) agents (.agents/skills/slim-pm) [default], 2) claude (.claude/skills/slim-pm), 3) cursor (.cursor/rules/slim-pm.mdc), 4) all";
      const answer = (await rl.question(`[slim-pm] Select install target (${optionsText}): `)).trim().toLowerCase();
      if (!answer || answer === "1" || answer === "agents") return ["agents"];
      if (answer === "2" || answer === "claude") return ["claude"];
      if (!isGlobal && (answer === "3" || answer === "cursor")) return ["cursor"];
      if (answer === "4" || (!isGlobal && answer === "all") || (isGlobal && (answer === "3" || answer === "all"))) {
        return isGlobal ? ["agents", "claude"] : [...VALID_INSTALL_TARGETS];
      }
      throw new Error(`Invalid selection "${answer}".`);
    } finally {
      rl.close();
    }
  }

  return ["agents"];
}

function tryRealpath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch (err) {
    if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) return null;
    throw err;
  }
}

function isSameOrInside(parent, target) {
  const p = process.platform === "win32" ? path.resolve(parent).toLowerCase() : path.resolve(parent);
  const t = process.platform === "win32" ? path.resolve(target).toLowerCase() : path.resolve(target);
  return p === t || pathIsInside(p, t);
}

function inspectSafeInstallPath(baseDir, relativeSegments, sourcePath) {
  const destFile = path.join(baseDir, ...relativeSegments);
  const destDir = path.dirname(destFile);
  const realBase = tryRealpath(baseDir);
  if (!realBase) {
    return { ok: false, destFile, destDir, reason: `Base directory "${baseDir}" does not exist; skipping "${destFile}".` };
  }

  let current = baseDir;
  for (const segment of relativeSegments.slice(0, -1)) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch (err) {
      if (err && err.code === "ENOENT") break;
      throw err;
    }
    if (stat.isSymbolicLink()) {
      return {
        ok: false,
        destFile,
        destDir,
        reason: `Skipping "${destFile}": ancestor path "${current}" is a symbolic link or junction.`
      };
    }
    if (!stat.isDirectory()) {
      return {
        ok: false,
        destFile,
        destDir,
        reason: `Skipping "${destFile}": ancestor path "${current}" exists and is not a directory.`
      };
    }
    const realCurrent = tryRealpath(current);
    if (!realCurrent || !isSameOrInside(realBase, realCurrent)) {
      return {
        ok: false,
        destFile,
        destDir,
        reason: `Skipping "${destFile}": ancestor path "${current}" resolves outside "${baseDir}".`
      };
    }
  }

  const realPkgRoot = tryRealpath(PACKAGE_ROOT) || path.resolve(PACKAGE_ROOT);
  const realDestDir = tryRealpath(destDir);
  if (realDestDir && isSameOrInside(realDestDir, realPkgRoot)) {
    return {
      ok: false,
      destFile,
      destDir,
      isSelfPackage: true,
      reason: `Skipping "${destFile}": target directory overlaps active slim-pm runtime "${PACKAGE_ROOT}".`
    };
  }

  let fileStat = null;
  try {
    fileStat = fs.lstatSync(destFile);
  } catch (err) {
    if (!err || err.code !== "ENOENT") throw err;
  }

  if (fileStat) {
    if (fileStat.isSymbolicLink()) {
      return {
        ok: false,
        destFile,
        destDir,
        reason: `Skipping "${destFile}": target file is a symbolic link (or broken symlink).`
      };
    }
    if (!fileStat.isFile()) {
      return {
        ok: false,
        destFile,
        destDir,
        reason: `Skipping "${destFile}": target exists and is not a regular file.`
      };
    }
    const realDest = tryRealpath(destFile);
    if (!realDest || !isSameOrInside(realBase, realDest)) {
      return {
        ok: false,
        destFile,
        destDir,
        reason: `Skipping "${destFile}": target resolves outside "${baseDir}".`
      };
    }
    const realSource = sourcePath ? tryRealpath(sourcePath) : null;
    if (
      (realSource && isSameOrInside(realSource, realDest) && isSameOrInside(realDest, realSource)) ||
      (sourcePath && path.resolve(sourcePath) === path.resolve(destFile))
    ) {
      return {
        ok: false,
        destFile,
        destDir,
        isSelfPackage: true,
        reason: `Skipping "${destFile}": target is the active source SKILL.md.`
      };
    }
  }

  return { ok: true, exists: Boolean(fileStat), destFile, destDir };
}

function inspectLegacyPortableDirs(destDir, warnings) {
  for (const dirName of ["scripts", "resources"]) {
    const legacyPath = path.join(destDir, dirName);
    let stat;
    try {
      stat = fs.lstatSync(legacyPath);
    } catch (err) {
      if (err && err.code === "ENOENT") continue;
      throw err;
    }
    if (stat.isSymbolicLink()) {
      warnings.push(
        `Detected symbolic link at "${legacyPath}"; left untouched (slim-pm install never deletes symlinks or legacy directories).`
      );
      continue;
    }
    if (!stat.isDirectory()) {
      warnings.push(
        `Detected non-directory entry at "${legacyPath}"; left untouched.`
      );
      continue;
    }
    warnings.push(
      `Detected legacy directory "${legacyPath}". Route X installs a thin SKILL.md only and never auto-deletes directories; verify no custom files exist and remove it manually if no longer needed.`
    );
  }
}

export async function installSkill(paths, flags) {
  const skillSrcPath = path.join(PACKAGE_ROOT, "SKILL.md");
  if (!fs.existsSync(skillSrcPath)) {
    throw new Error(`Missing SKILL.md at ${skillSrcPath}`);
  }

  const skillRaw = fs.readFileSync(skillSrcPath, "utf8");
  const cliVersion = getPackageVersion();
  const thinSkillContent = renderThinSkill(skillRaw, cliVersion);

  const isGlobal = Boolean(flags.global);
  const force = Boolean(flags.force);
  const dryRun = Boolean(flags["dry-run"]);
  const baseDir = isGlobal ? os.homedir() : paths.rootDir;

  let targets = parseInstallTargets(flags.target);
  if (targets.length === 1 && targets[0] === "auto") {
    targets = await resolveAutoTargets(baseDir, isGlobal);
  }

  const summary = {
    scope: isGlobal ? "global" : "project",
    baseDir,
    dryRun,
    targets: [],
    created: [],
    updated: [],
    skipped: [],
    removed: [],
    warnings: []
  };

  // Phase 1: Read-only validation and execution planning across all targets.
  const plannedWrites = [];
  for (const target of targets) {
    if (target === "agents" || target === "claude") {
      const folderName = target === "agents" ? ".agents" : ".claude";
      const check = inspectSafeInstallPath(baseDir, [folderName, "skills", "slim-pm", "SKILL.md"], skillSrcPath);
      if (!check.ok) {
        summary.skipped.push(check.destFile);
        summary.warnings.push(check.reason);
        summary.targets.push(target);
        continue;
      }
      if (check.exists && !force) {
        summary.skipped.push(check.destFile);
      } else {
        plannedWrites.push({
          action: check.exists ? "update" : "create",
          destFile: check.destFile,
          content: thinSkillContent
        });
      }
      inspectLegacyPortableDirs(check.destDir, summary.warnings);
      summary.targets.push(target);
      continue;
    }

    if (target === "cursor") {
      if (isGlobal) {
        summary.warnings.push('Skipping "cursor": .cursor/rules/ is project-scoped (omit --global to install for Cursor).');
        continue;
      }
      const check = inspectSafeInstallPath(paths.rootDir, [".cursor", "rules", "slim-pm.mdc"], null);
      if (!check.ok) {
        summary.skipped.push(check.destFile);
        summary.warnings.push(check.reason);
        summary.targets.push(target);
        continue;
      }
      if (check.exists && !force) {
        summary.skipped.push(check.destFile);
      } else {
        plannedWrites.push({
          action: check.exists ? "update" : "create",
          destFile: check.destFile,
          content: renderCursorRule(skillRaw, cliVersion)
        });
      }
      summary.targets.push(target);
    }
  }

  // Phase 2: Execute planned writes (or populate dry-run summary without touching disk).
  for (const op of plannedWrites) {
    if (dryRun) {
      if (op.action === "update") summary.updated.push(op.destFile);
      else summary.created.push(op.destFile);
      continue;
    }
    try {
      writeFileAtomic(op.destFile, op.content);
      if (op.action === "update") summary.updated.push(op.destFile);
      else summary.created.push(op.destFile);
    } catch (err) {
      const completed = [...summary.created, ...summary.updated];
      const completedNote = completed.length > 0 ? ` Already written: ${completed.join(", ")}.` : "";
      throw new Error(
        `Failed to write "${op.destFile}": ${err instanceof Error ? err.message : String(err)}.${completedNote}`
      );
    }
  }

  return summary;
}
