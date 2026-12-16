import fs from "node:fs";
import path from "node:path";
import { todayDate, doctorCheck } from "./util.mjs";
import { countFileLines, pathIsInside } from "./fs-paths.mjs";
import { buildTree } from "./tasks-core.mjs";

function parseDecisionsMarkdown(raw) {
  const entries = [];
  const blocks = String(raw || "").split(/^###\s+/m);
  for (const block of blocks) {
    const lines = block.trim().split(/\r?\n/);
    if (lines.length === 0) continue;
    const head = /^([^|\r\n]+?)\s*\|\s*([^|\r\n]+?)\s*\|\s*(.+)$/.exec(lines[0].trim());
    if (!head) continue;
    const id = head[1].trim();
    const date = head[2].trim();
    const title = head[3].trim();
    if (!id || id.includes("XXX")) continue;
    let decision = "";
    let reason = "";
    let approvedBy = "";
    let linkedTasks = [];
    for (const line of lines.slice(1)) {
      const decM = /^-\s*\*\*Decision\*\*:\s*(.+)$/i.exec(line.trim());
      if (decM) decision = decM[1].trim();
      const reasonM = /^-\s*\*\*Reason\*\*:\s*(.+)$/i.exec(line.trim());
      if (reasonM) reason = reasonM[1].trim();
      const appM = /^-\s*\*\*(?:Approved By|Approver|Agent)\*\*:\s*(.+)$/i.exec(line.trim());
      if (appM) approvedBy = appM[1].trim();
      const linkM = /^-\s*\*\*Linked Task\*\*:\s*(.+)$/i.exec(line.trim());
      if (linkM) {
        const clean = linkM[1].replace(/`/g, "").trim();
        if (clean && clean.toLowerCase() !== "none") {
          linkedTasks = clean
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        }
      }
    }
    entries.push({ id, date, title, decision, reason, linkedTasks, approvedBy });
  }
  return entries.reverse();
}

function detectDefaultActor(rootDir) {
  try {
    const gitConfigPath = path.join(rootDir, ".git", "config");
    if (!fs.existsSync(gitConfigPath)) return "";
    const cfg = fs.readFileSync(gitConfigPath, "utf8");
    const ghMatch = /url\s*=\s*[^\r\n]*github\.com[:/]([^/\s]+)\//i.exec(cfg);
    if (ghMatch && ghMatch[1]) return `@${ghMatch[1].trim()}`;
    const userSec = /\[user\]([\s\S]*?)(?:\n\[|$)/i.exec(cfg);
    if (userSec) {
      const nameMatch = /name\s*=\s*([^\r\n]+)/i.exec(userSec[1]);
      if (nameMatch && nameMatch[1].trim()) return `@${nameMatch[1].trim().replace(/\s+/g, "-")}`;
    }
  } catch {
    // Ignore git config read errors.
  }
  return "";
}

export function inspectDocLineCaps(paths) {
  const overLimit = [];
  const missing = [];
  let realProjectDir;
  try {
    realProjectDir = fs.realpathSync(paths.projectDir);
  } catch {
    realProjectDir = path.resolve(paths.projectDir);
  }
  const inspect = (filePath, displayPath, cap) => {
    try {
      if (!fs.existsSync(filePath)) {
        missing.push({ path: displayPath, message: "file is missing" });
        return;
      }
      if (!fs.statSync(filePath).isFile()) {
        missing.push({ path: displayPath, message: "not a file" });
        return;
      }
      const realFile = fs.realpathSync(filePath);
      if (!pathIsInside(realProjectDir, realFile)) {
        missing.push({ path: displayPath, message: "resolves outside the project directory" });
        return;
      }
      const lineCount = countFileLines(realFile);
      if (lineCount > cap) overLimit.push({ path: displayPath, lineCount, cap });
    } catch (err) {
      missing.push({ path: displayPath, message: `cannot inspect: ${err.message}` });
    }
  };

  inspect(paths.overviewPath, path.relative(paths.rootDir, paths.overviewPath).replace(/\\/g, "/"), 80);
  try {
    if (fs.existsSync(paths.notesDir)) {
      if (!fs.statSync(paths.notesDir).isDirectory()) {
        missing.push({ path: path.relative(paths.rootDir, paths.notesDir).replace(/\\/g, "/"), message: "not a directory" });
      } else if (!pathIsInside(realProjectDir, fs.realpathSync(paths.notesDir))) {
        missing.push({ path: path.relative(paths.rootDir, paths.notesDir).replace(/\\/g, "/"), message: "resolves outside the project directory" });
      } else {
        for (const name of fs.readdirSync(paths.notesDir).filter((entry) => entry.endsWith(".md")).sort()) {
          inspect(path.join(paths.notesDir, name), path.relative(paths.rootDir, path.join(paths.notesDir, name)).replace(/\\/g, "/"), 50);
        }
      }
    }
  } catch (err) {
    missing.push({ path: path.relative(paths.rootDir, paths.notesDir).replace(/\\/g, "/"), message: `cannot inspect: ${err.message}` });
  }

  const details = {};
  if (overLimit.length > 0) details.overLimit = overLimit;
  if (missing.length > 0) details.missing = missing;
  if (overLimit.length > 0 || missing.length > 0) {
    const messages = [
      ...overLimit.map((file) => `${file.path} has ${file.lineCount} lines (cap ${file.cap})`),
      ...missing.map((file) => `${file.path} ${file.message}`)
    ];
    const fixes = [];
    if (overLimit.length > 0) fixes.push("trim files to their documented line caps");
    if (missing.length > 0) fixes.push("restore missing docs and keep links inside the project directory");
    return doctorCheck("doc-line-caps", "warning", `${messages.join("; ")}. Fix by ${fixes.join(" and ")}.`, details);
  }
  return doctorCheck("doc-line-caps", "pass", "overview.md and notes/*.md are within their line limits.");
}

export function inspectDocLinks(paths, data) {
  let realRoot;
  try {
    realRoot = fs.realpathSync(paths.rootDir);
  } catch (err) {
    return doctorCheck("doc-links", "warning", `Cannot resolve workspace root: ${err.message}`);
  }

  let decisionIds = new Set();
  try {
    if (fs.existsSync(paths.decisionsPath) && fs.statSync(paths.decisionsPath).isFile()) {
      const decisionsRaw = fs.readFileSync(paths.decisionsPath, "utf8");
      decisionIds = new Set(Array.from(decisionsRaw.matchAll(/^###\s+(DEC-\d+)\s*\|/gim), (match) => match[1].toUpperCase()));
    }
  } catch (err) {
    return doctorCheck("doc-links", "warning", `Cannot inspect decisions.md: ${err.message}`);
  }

  const broken = [];
  for (const task of data.tasks) {
    if (typeof task.doc !== "string" || !task.doc.trim()) continue;
    const doc = task.doc.trim();
    if (/^DEC-/i.test(doc)) {
      if (!/^DEC-\d+$/i.test(doc) || !decisionIds.has(doc.toUpperCase())) {
        broken.push({ task: task.id, doc, reason: "decision ID is missing from decisions.md" });
      }
      continue;
    }

    try {
      if (path.isAbsolute(doc)) {
        broken.push({ task: task.id, doc, reason: "path must be relative to the workspace root" });
        continue;
      }
      const target = path.resolve(paths.rootDir, doc);
      if (!pathIsInside(paths.rootDir, target)) {
        broken.push({ task: task.id, doc, reason: "path escapes the workspace root" });
        continue;
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        broken.push({ task: task.id, doc, reason: "file does not exist" });
        continue;
      }
      const realTarget = fs.realpathSync(target);
      if (!pathIsInside(realRoot, realTarget)) {
        broken.push({ task: task.id, doc, reason: "resolved file escapes the workspace root" });
      }
    } catch (err) {
      broken.push({ task: task.id, doc, reason: err.message });
    }
  }

  if (broken.length > 0) {
    const detail = broken.map((item) => `${item.task}: ${item.doc} (${item.reason})`).join("; ");
    return doctorCheck("doc-links", "warning", `Broken task doc links: ${detail}. Fix each doc value to a decision ID or existing workspace file.`, { broken });
  }
  return doctorCheck("doc-links", "pass", "All task doc links resolve inside the workspace.");
}

export function inspectDecisionFormat(paths) {
  try {
    const decisionsPath = path.relative(paths.rootDir, paths.decisionsPath).replace(/\\/g, "/");
    if (!fs.existsSync(paths.decisionsPath) || !fs.statSync(paths.decisionsPath).isFile()) {
      return doctorCheck("decisions-format", "warning", `Missing ${decisionsPath}; restore decisions.md to keep decision links verifiable.`);
    }
    const raw = fs.readFileSync(paths.decisionsPath, "utf8");
    const seen = new Set();
    const duplicates = new Set();
    for (const match of raw.matchAll(/^###\s+(DEC-\d+)\s*\|/gim)) {
      const id = match[1].toUpperCase();
      if (seen.has(id)) duplicates.add(id);
      seen.add(id);
    }
    if (duplicates.size > 0) {
      const ids = [...duplicates].sort();
      return doctorCheck("decisions-format", "warning", `Duplicate decision IDs: ${ids.join(", ")}. Give each decision a unique DEC number.`, { duplicates: ids });
    }
    return doctorCheck("decisions-format", "pass", "decisions.md exists and decision IDs are unique.");
  } catch (err) {
    return doctorCheck("decisions-format", "warning", `Cannot inspect decisions.md: ${err.message}`);
  }
}

export function listProjectDocs(paths) {
  const toRel = (p) => path.relative(paths.rootDir, p).replace(/\\/g, "/");
  const files = [];
  for (const [name, fullPath, group, lineCap] of [
    ["overview.md", paths.overviewPath, "core", 80],
    ["decisions.md", paths.decisionsPath, "core", null],
    ["roadmap.markmap.md", paths.markmapPath, "core", null]
  ]) {
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      files.push({ name, path: toRel(fullPath), group, lineCount: countFileLines(fullPath), lineCap });
    }
  }
  if (fs.existsSync(paths.notesDir) && fs.statSync(paths.notesDir).isDirectory()) {
    const noteNames = fs.readdirSync(paths.notesDir).filter((n) => n.endsWith(".md")).sort();
    for (const n of noteNames) {
      const fullPath = path.join(paths.notesDir, n);
      if (fs.statSync(fullPath).isFile()) {
        files.push({ name: `notes/${n}`, path: toRel(fullPath), group: "notes", lineCount: countFileLines(fullPath), lineCap: 50 });
      }
    }
  }
  if (fs.existsSync(paths.reportsDir) && fs.lstatSync(paths.reportsDir).isDirectory()) {
    const reports = fs.realpathSync(paths.reportsDir);
    if (pathIsInside(fs.realpathSync(paths.projectDir), reports)) {
      const names = fs.readdirSync(reports).filter((name) => name.endsWith(".md")).sort();
      for (const name of names) {
        const file = path.join(reports, name);
        if (!fs.lstatSync(file).isFile()) continue;
        files.push({
          name: `reports/${name}`, path: toRel(path.join(paths.reportsDir, name)),
          group: "reports", lineCount: countFileLines(file), lineCap: null
        });
      }
    }
  }
  const decisions = fs.existsSync(paths.decisionsPath)
    ? parseDecisionsMarkdown(fs.readFileSync(paths.decisionsPath, "utf8"))
    : [];
  return {
    projectDirRel: toRel(paths.projectDir) || "docs/project",
    tasksFileRel: toRel(paths.tasksPath) || "docs/project/tasks.json",
    defaultActor: detectDefaultActor(paths.rootDir),
    files,
    decisions
  };
}

function normalizeDecisionText(raw, field) {
  if (typeof raw !== "string") throw new Error(`Decision ${field} is required.`);
  const clean = raw.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (!clean) throw new Error(`Decision ${field} is required.`);
  return clean;
}

export function appendDecision(paths, data, body, options = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Invalid decision request.");
  }
  if (!fs.existsSync(paths.decisionsPath) || !fs.statSync(paths.decisionsPath).isFile()) {
    throw new Error("docs/project/decisions.md is missing or is not a file.");
  }
  const projectReal = fs.realpathSync(paths.projectDir);
  const decisionsReal = fs.realpathSync(paths.decisionsPath);
  const relative = path.relative(projectReal, decisionsReal);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Decision file must stay inside the project docs directory.");
  }

  const title = normalizeDecisionText(body.title, "title");
  const decision = normalizeDecisionText(body.decision, "text");
  const reason = normalizeDecisionText(body.reason, "reason");
  const cleanOpt = (v) => (typeof v === "string" ? v.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim() : "");
  const owner = cleanOpt(body.owner);
  const agent = cleanOpt(body.approvedBy || body.agent);
  const approvedBy = owner && agent && !agent.toLowerCase().startsWith(owner.toLowerCase())
    ? `${owner} · ${agent}`
    : (agent || owner);
  const tree = buildTree(data);
  const linkedTasksRaw = body.linkedTasks === undefined ? [] : body.linkedTasks;
  if (!Array.isArray(linkedTasksRaw)) throw new Error("Linked tasks must be an array.");
  const linkedTasks = Array.from(new Set(linkedTasksRaw.map((id) => String(id || "").trim()).filter(Boolean)));
  const unknownTask = linkedTasks.find((id) => !tree.nodesById.has(id));
  if (unknownTask) throw new Error(`Linked task not found: ${unknownTask}`);

  const existing = fs.readFileSync(decisionsReal, "utf8");
  const idPattern = /^###\s+DEC-(\d+)\s*\|/gm;
  let maxId = 0;
  for (const match of existing.matchAll(idPattern)) {
    maxId = Math.max(maxId, Number(match[1]) || 0);
  }
  const id = `DEC-${String(maxId + 1).padStart(3, "0")}`;
  const date = todayDate();
  const linkedText = linkedTasks.length > 0 ? linkedTasks.map((taskId) => `\u0060${taskId}\u0060`).join(", ") : "none";
  const markdownLines = [
    `### ${id} | ${date} | ${title}`,
    `- **Decision**: ${decision}`,
    `- **Reason**: ${reason}`,
    `- **Linked Task**: ${linkedText}`
  ];
  if (approvedBy) markdownLines.push(`- **Approved By**: ${approvedBy}`);
  const markdown = markdownLines.join("\n");
  const result = {
    entry: { id, date, title, decision, reason, linkedTasks, approvedBy },
    markdown
  };
  if (options.expectedMarkdown !== undefined && options.expectedMarkdown !== markdown) {
    const err = new Error("Decision log changed since preview; preview the entry again.");
    err.statusCode = 409;
    throw err;
  }
  if (!options.preview) {
    const separator = existing.length === 0 ? "" : existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
    fs.appendFileSync(decisionsReal, `${separator}${markdown}\n`, "utf8");
  }
  return result;
}

const SAFE_DOC_EXTENSIONS = new Set([".md", ".markdown", ".txt"]);

export function readSafeProjectDoc(paths, requestedFile) {
  const cleanReq = String(requestedFile || "").trim();
  if (!cleanReq || cleanReq.includes("\0")) {
    throw new Error("Missing or invalid file parameter.");
  }
  const realRoot = fs.realpathSync(paths.rootDir);
  const candidates = [path.resolve(paths.projectDir, cleanReq), path.resolve(paths.rootDir, cleanReq)];
  let resolved = null;
  for (const cand of candidates) {
    const rel = path.relative(paths.rootDir, cand);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
      continue;
    }
    if (/(^|[\\/])(\.git|\.env)/i.test(rel)) {
      throw new Error(`Access denied for restricted path: ${cleanReq}`);
    }
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      const realTarget = fs.realpathSync(cand);
      const realRel = path.relative(realRoot, realTarget);
      if (!realRel || realRel.startsWith("..") || path.isAbsolute(realRel)) {
        throw new Error("Access denied: path must stay inside workspace root.");
      }
      if (/(^|[\\/])(\.git|\.env)/i.test(realRel)) {
        throw new Error(`Access denied for restricted path: ${cleanReq}`);
      }
      const ext = path.extname(realTarget).toLowerCase();
      if (!SAFE_DOC_EXTENSIONS.has(ext)) {
        throw new Error(`Access denied: unsupported document file type (${ext || "none"}).`);
      }
      resolved = realTarget;
      break;
    }
  }
  if (!resolved) {
    // Check if any candidate escaped rootDir specifically to give a clear security error.
    for (const cand of candidates) {
      const rel = path.relative(paths.rootDir, cand);
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        throw new Error("Access denied: path must stay inside workspace root.");
      }
    }
    throw new Error(`Document not found: ${cleanReq}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.size > 256 * 1024) {
    throw new Error("Document too large to preview (> 256KB).");
  }
  return {
    path: path.relative(realRoot, resolved).replace(/\\/g, "/"),
    content: fs.readFileSync(resolved, "utf8"),
    size: stat.size
  };
}
