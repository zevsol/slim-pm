#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PACKAGE_ROOT = path.resolve(__dirname, "..");
const RESOURCES_DIR = path.resolve(PACKAGE_ROOT, "resources");
const FALLBACK_VERSION = "0.1.0";

const VALID_STATUSES = ["todo", "doing", "review", "done", "blocked", "dropped"];
const VALID_PRIORITIES = ["P0", "P1", "P2"];
const VALID_INSTALL_TARGETS = ["agents", "claude", "cursor"];
const BOOLEAN_FLAGS = new Set(["fold", "unfold", "force", "json", "strict", "dry-run", "global", "help", "version"]);
const PRIO_RANK = { P0: 0, P1: 1, P2: 2 };
const STATUS_META = {
  todo: { icon: "⬜", label: "Todo" },
  doing: { icon: "🚧", label: "Doing" },
  review: { icon: "🔍", label: "Review" },
  done: { icon: "✅", label: "Done" },
  blocked: { icon: "⛔", label: "Blocked" },
  dropped: { icon: "🗑️", label: "Dropped" }
};

const MAX_JSON_BYTES = 64 * 1024;
const EXPECTED_VERSION = Symbol("expectedVersion");

function getPackageVersion() {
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

function fail(message, code = 1) {
  console.error(`[slim-pm] Error: ${message}`);
  process.exit(code);
}

// Atomic write in the same directory so system temp dirs are never touched.
function writeFileAtomic(targetPath, content) {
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

function nowLocalIso(after) {
  const previous = Date.parse(after || "");
  const d = new Date(Math.max(Date.now(), Number.isFinite(previous) ? previous + 1 : 0));
  const pad = (n) => String(n).padStart(2, "0");
  const tzOffsetMin = -d.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(tzOffsetMin);
  const hh = pad(Math.floor(absMin / 60));
  const mm = pad(absMin % 60);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}${sign}${hh}:${mm}`
  );
}

function normalizeAssignee(raw) {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") throw new Error("Assignee must be a string.");
  const value = raw.trim();
  return !value || value.toLowerCase() === "none" ? "" : value;
}

function checkExpectedVersion(data, expected) {
  if (expected === undefined) return;
  if (typeof expected !== "string" || !expected.trim()) throw new Error("Expected updatedAt must be a non-empty string.");
  if (data.updatedAt !== expected) {
    const err = new Error("Tasks changed on disk; refresh before saving.");
    err.statusCode = 409;
    err.currentUpdatedAt = data.updatedAt;
    throw err;
  }
  Object.defineProperty(data, EXPECTED_VERSION, { value: expected });
}

function todayDate() {
  return nowLocalIso().slice(0, 10);
}

function resolvePaths(flags) {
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

function normalizePriority(raw) {
  if (raw === undefined || raw === null) {
    return null;
  }
  const clean = String(raw).trim().toUpperCase();
  if (!clean || clean === "NONE") {
    return null;
  }
  if (!VALID_PRIORITIES.includes(clean)) {
    throw new Error(`Invalid priority "${raw}". Allowed: ${VALID_PRIORITIES.join(", ")}, none`);
  }
  return clean;
}

function normalizeDepends(raw) {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return [];
  }
  const list = Array.isArray(raw)
    ? raw.map((s) => String(s).trim())
    : String(raw)
        .split(",")
        .map((s) => s.trim());
  const cleaned = list.filter((s) => s && s.toLowerCase() !== "none");
  return Array.from(new Set(cleaned));
}

function normalizeTags(raw) {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return [];
  }
  const list = Array.isArray(raw)
    ? raw.map((s) => String(s).trim())
    : String(raw)
        .split(",")
        .map((s) => s.trim());
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const clean = item.replace(/^#+/, "").trim();
    if (!clean || clean.toLowerCase() === "none") continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function normalizeDoc(raw) {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return "";
  }
  const clean = String(raw).trim();
  if (!clean || clean.toLowerCase() === "none") {
    return "";
  }
  return clean;
}

function loadTemplate(name, fallback) {
  const tplPath = path.join(RESOURCES_DIR, name);
  if (fs.existsSync(tplPath)) {
    return fs.readFileSync(tplPath, "utf8");
  }
  return fallback;
}

function initProject(paths, flags) {
  const projectName = String(flags.project || path.basename(paths.rootDir) || "My Project").trim();
  const force = Boolean(flags.force);
  const now = nowLocalIso();
  const date = todayDate();

  fs.mkdirSync(paths.projectDir, { recursive: true });
  fs.mkdirSync(paths.notesDir, { recursive: true });

  const overviewTpl = loadTemplate(
    "overview.template.md",
    "# Project Overview\n\n> Keep <= 80 lines.\n\n## 1. Goal & Stack\n\n- **Goal**: <Describe core goal>\n- **Current Stage**: `P1`\n"
  );
  const decisionsTpl = loadTemplate(
    "decisions.template.md",
    `# Decision & Change Log (Append-Only)\n\n### DEC-001 | ${date} | Initialize slim-pm\n- **Decision**: Adopt flat tasks.json + Markmap + concise docs.\n- **Reason**: Minimize AI token burn while keeping humans and agents in sync.\n- **Linked Task**: \`P1.1\`\n`
  );
  const tasksTpl = loadTemplate(
    "tasks.template.json",
    JSON.stringify(
      {
        version: 1,
        project: "{{PROJECT}}",
        updatedAt: "{{UPDATED_AT}}",
        tasks: [
          { id: "P1", parent: null, title: "Setup & Scope Alignment", status: null, note: "Lock boundaries" },
          { id: "P1.1", parent: "P1", title: "Define scope & acceptance gates", status: "todo", priority: "P0", note: "Update overview.md" },
          { id: "P1.2", parent: "P1", title: "Verify build & smoke test", status: "todo", priority: "P1", dependsOn: ["P1.1"], note: "Run baseline checks" }
        ]
      },
      null,
      2
    ) + "\n"
  );

  const renderVars = (text) =>
    text
      .replace(/\{\{PROJECT\}\}/g, projectName)
      .replace(/\{\{UPDATED_AT\}\}/g, now)
      .replace(/\{\{DATE\}\}/g, date);

  const created = [];
  const skipped = [];

  for (const [target, raw] of [
    [paths.overviewPath, renderVars(overviewTpl)],
    [paths.decisionsPath, renderVars(decisionsTpl)],
    [paths.tasksPath, renderVars(tasksTpl)]
  ]) {
    if (fs.existsSync(target) && !force) {
      skipped.push(path.relative(paths.rootDir, target));
    } else {
      writeFileAtomic(target, raw);
      created.push(path.relative(paths.rootDir, target));
    }
  }

  const data = loadData(paths);
  const tree = saveAndBuild(paths, data);
  return { created, skipped, tree };
}

function loadData(paths) {
  if (!fs.existsSync(paths.tasksPath)) {
    throw new Error(`Missing tasks file: ${paths.tasksPath} (run "init" first)`);
  }
  const raw = fs.readFileSync(paths.tasksPath, "utf8");
  const data = JSON.parse(raw);
  validateData(data);
  return data;
}

function validateData(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.tasks)) {
    throw new Error("Invalid tasks.json format: expected { tasks: [] }.");
  }
  const byId = new Map();
  for (const task of data.tasks) {
    if (!task || typeof task !== "object") {
      throw new Error("Task entry must be an object.");
    }
    if (typeof task.id !== "string" || !task.id.trim()) {
      throw new Error("Every task must have a non-empty string id.");
    }
    if (byId.has(task.id)) {
      throw new Error(`Duplicate task id: ${task.id}`);
    }
    if (typeof task.title !== "string" || !task.title.trim()) {
      throw new Error(`Task ${task.id} must have a non-empty title.`);
    }
    if (task.parent !== null && typeof task.parent !== "string") {
      throw new Error(`Task ${task.id} has invalid parent.`);
    }
    if (task.status !== null && !VALID_STATUSES.includes(task.status)) {
      throw new Error(`Task ${task.id} has invalid status: ${task.status}`);
    }
    if (task.priority !== undefined && task.priority !== null && !VALID_PRIORITIES.includes(task.priority)) {
      throw new Error(`Task ${task.id} has invalid priority: ${task.priority}`);
    }
    if (task.dependsOn !== undefined) {
      if (!Array.isArray(task.dependsOn) || task.dependsOn.some((d) => typeof d !== "string" || !d.trim())) {
        throw new Error(`Task ${task.id} has invalid dependsOn array.`);
      }
      if (task.dependsOn.includes(task.id)) {
        throw new Error(`Task ${task.id} cannot depend on itself.`);
      }
    }
    if (task.tags !== undefined && task.tags !== null) {
      if (!Array.isArray(task.tags) || task.tags.some((tg) => typeof tg !== "string" || !tg.trim())) {
        throw new Error(`Task ${task.id} has invalid tags array.`);
      }
    }
    if (task.doc !== undefined && task.doc !== null && typeof task.doc !== "string") {
      throw new Error(`Task ${task.id} has invalid doc string.`);
    }
    if (task.assignee !== undefined && (typeof task.assignee !== "string" || !task.assignee.trim())) {
      throw new Error(`Task ${task.id} has invalid assignee.`);
    }
    byId.set(task.id, task);
  }

  for (const task of data.tasks) {
    if (task.parent !== null && !byId.has(task.parent)) {
      throw new Error(`Task ${task.id} references missing parent: ${task.parent}`);
    }
    if (Array.isArray(task.dependsOn)) {
      for (const depId of task.dependsOn) {
        if (!byId.has(depId)) {
          throw new Error(`Task ${task.id} depends on missing task: ${depId}`);
        }
      }
    }
  }
  const parentIds = new Set(data.tasks.filter((task) => task.parent !== null).map((task) => task.parent));
  for (const task of data.tasks) {
    if (parentIds.has(task.id) && task.assignee !== undefined) {
      throw new Error(`Parent task ${task.id} cannot have an assignee.`);
    }
  }

  // Detect parent cycles before aggregating tree nodes.
  for (const task of data.tasks) {
    const visited = new Set([task.id]);
    let cur = task.parent;
    while (cur !== null) {
      if (visited.has(cur)) {
        throw new Error(`Cycle detected involving task id: ${cur}`);
      }
      visited.add(cur);
      cur = byId.get(cur).parent;
    }
  }

  // Prevent deadlocks where a child depends on one of its own ancestors.
  for (const task of data.tasks) {
    if (!Array.isArray(task.dependsOn) || task.dependsOn.length === 0) continue;
    const ancestors = new Set();
    let cur = task.parent;
    while (cur !== null) {
      ancestors.add(cur);
      cur = byId.get(cur).parent;
    }
    for (const depId of task.dependsOn) {
      if (ancestors.has(depId)) {
        throw new Error(`Task ${task.id} cannot depend on its ancestor: ${depId}`);
      }
    }
  }

  // Detect direct and transitive dependsOn cycles via 3-color DFS.
  const depState = new Map();
  const stack = [];
  function visitDeps(taskId) {
    const st = depState.get(taskId) || 0;
    if (st === 2) return;
    if (st === 1) {
      const idx = stack.indexOf(taskId);
      const cycle = [...stack.slice(idx), taskId].join(" -> ");
      throw new Error(`Dependency cycle detected: ${cycle}`);
    }
    depState.set(taskId, 1);
    stack.push(taskId);
    const task = byId.get(taskId);
    if (Array.isArray(task.dependsOn)) {
      for (const depId of task.dependsOn) {
        visitDeps(depId);
      }
    }
    stack.pop();
    depState.set(taskId, 2);
  }
  for (const task of data.tasks) {
    if ((depState.get(task.id) || 0) === 0) {
      visitDeps(task.id);
    }
  }
}

function buildTree(data) {
  const nodesById = new Map();
  const roots = [];

  data.tasks.forEach((t, order) => {
    nodesById.set(t.id, {
      ...t,
      order,
      priority: VALID_PRIORITIES.includes(t.priority) ? t.priority : null,
      dependsOn: Array.isArray(t.dependsOn) ? [...t.dependsOn] : [],
      tags: normalizeTags(Array.isArray(t.tags) ? t.tags : []) || [],
      doc: typeof t.doc === "string" ? t.doc.trim() : "",
      note: typeof t.note === "string" ? t.note.trim() : "",
      assignee: typeof t.assignee === "string" ? t.assignee.trim() : "",
      fold: Boolean(t.fold),
      children: [],
      isParent: false,
      computedStatus: t.status || "todo",
      isReady: false,
      doneCount: 0,
      totalCount: 0
    });
  });

  for (const node of nodesById.values()) {
    if (node.parent === null) {
      roots.push(node);
    } else {
      nodesById.get(node.parent).children.push(node);
    }
  }

  function compute(node) {
    if (node.children.length === 0) {
      node.isParent = false;
      const st = VALID_STATUSES.includes(node.status) ? node.status : "todo";
      node.computedStatus = st;
      node.totalCount = st === "dropped" ? 0 : 1;
      node.doneCount = st === "done" ? 1 : 0;
      return;
    }

    node.isParent = true;
    let done = 0;
    let total = 0;
    let hasBlocked = false;
    let hasDoing = false;
    let hasReview = false;
    let allDropped = true;

    for (const child of node.children) {
      compute(child);
      done += child.doneCount;
      total += child.totalCount;
      if (child.computedStatus !== "dropped") allDropped = false;
      if (child.computedStatus === "blocked") hasBlocked = true;
      if (child.computedStatus === "doing") hasDoing = true;
      if (child.computedStatus === "review") hasReview = true;
    }

    node.doneCount = done;
    node.totalCount = total;

    if (allDropped) node.computedStatus = "dropped";
    else if (total > 0 && done === total) node.computedStatus = "done";
    else if (hasBlocked) node.computedStatus = "blocked";
    else if (hasDoing) node.computedStatus = "doing";
    else if (hasReview) node.computedStatus = "review";
    else if (done > 0) node.computedStatus = "doing";
    else node.computedStatus = "todo";
  }

  let projectDone = 0;
  let projectTotal = 0;
  for (const root of roots) {
    compute(root);
    projectDone += root.doneCount;
    projectTotal += root.totalCount;
  }

  const tagMap = new Map();
  const counts = { todo: 0, doing: 0, review: 0, done: 0, blocked: 0, dropped: 0, ready: 0 };
  for (const node of nodesById.values()) {
    for (const tg of node.tags) {
      const k = tg.toLowerCase();
      if (!tagMap.has(k)) tagMap.set(k, tg);
    }
    if (!node.isParent) {
      if (Object.prototype.hasOwnProperty.call(counts, node.computedStatus)) {
        counts[node.computedStatus]++;
      }
      if (node.computedStatus === "todo" || node.computedStatus === "doing") {
        node.isReady = node.dependsOn.every((depId) => {
          const dep = nodesById.get(depId);
          return dep && dep.computedStatus === "done";
        });
        if (node.isReady) counts.ready++;
      }
    }
  }

  const allTags = Array.from(tagMap.values()).sort((a, b) => a.localeCompare(b));
  return { roots, nodesById, projectDone, projectTotal, allTags, counts };
}

function getReadyLeaves(tree) {
  const ready = [];
  for (const node of tree.nodesById.values()) {
    if (!node.isParent && node.isReady) {
      ready.push(node);
    }
  }
  ready.sort((a, b) => {
    if (a.computedStatus !== b.computedStatus) {
      return a.computedStatus === "doing" ? -1 : 1;
    }
    const pa = a.priority ? PRIO_RANK[a.priority] : 9;
    const pb = b.priority ? PRIO_RANK[b.priority] : 9;
    if (pa !== pb) return pa - pb;
    return a.order - b.order;
  });
  return ready;
}

function formatReadyTask(node) {
  const item = {
    id: node.id,
    title: node.title,
    status: node.computedStatus,
    priority: node.priority,
    dependsOn: node.dependsOn,
    note: node.note
  };
  if (node.tags.length > 0) item.tags = node.tags;
  if (node.doc) item.doc = node.doc;
  if (node.assignee) item.assignee = node.assignee;
  return item;
}

function serializeNextPayload(tree) {
  const ready = getReadyLeaves(tree);
  return {
    progress: `${tree.projectDone}/${tree.projectTotal}`,
    readyCount: ready.length,
    next: ready[0] ? formatReadyTask(ready[0]) : null,
    ready: ready.map(formatReadyTask)
  };
}

function escapeInline(text) {
  return text.replace(/\r?\n+/g, " ").trim();
}

function formatTitle(title, status) {
  const safe = escapeInline(title);
  return status === "dropped" ? `~~${safe}~~` : safe;
}

function formatMarkmapTags(tags) {
  if (!Array.isArray(tags) || tags.length === 0) return "";
  return " " + tags.map((tg) => `\`#${escapeInline(tg)}\``).join(" ");
}

function renderMarkmap(data) {
  const { roots, projectDone, projectTotal } = buildTree(data);
  const lines = [
    "---",
    `title: ${escapeInline(data.project || "Project Roadmap")}`,
    "markmap:",
    "  colorFreezeLevel: 2",
    "  initialExpandLevel: 3",
    "---",
    "",
    "<!-- AUTO-GENERATED BY slim-pm FROM tasks.json - DO NOT EDIT MANUALLY -->",
    "",
    `# ${escapeInline(data.project || "Project Roadmap")} (\`${projectDone}/${projectTotal}\`)`,
    ""
  ];

  function renderChild(node, depth) {
    const indent = "  ".repeat(depth);
    const meta = STATUS_META[node.computedStatus] || STATUS_META.todo;
    const title = formatTitle(node.title, node.computedStatus);
    const prioTag = node.priority ? ` \`[${node.priority}]\`` : "";
    const tagSuffix = formatMarkmapTags(node.tags);
    const depTag = node.dependsOn.length > 0 ? ` *(after: ${node.dependsOn.join(", ")})*` : "";
    const shouldFold = node.fold || node.computedStatus === "done" || node.computedStatus === "dropped";

    if (node.isParent) {
      const foldMarker = shouldFold ? " <!-- markmap: fold -->" : "";
      lines.push(
        `${indent}- ${meta.icon} **${node.id}**${prioTag} ${title}${tagSuffix} (\`${node.doneCount}/${node.totalCount}\`)${foldMarker}`
      );
      if (node.doc) {
        lines.push(`${indent}  - Doc: \`${escapeInline(node.doc)}\``);
      }
      for (const child of node.children) {
        renderChild(child, depth + 1);
      }
      return;
    }

    const hasDoc = Boolean(node.doc);
    const hasNote = Boolean(node.note);
    const foldMarker = shouldFold || hasNote || hasDoc ? " <!-- markmap: fold -->" : "";
    lines.push(`${indent}- ${meta.icon} **${node.id}**${prioTag} ${title}${tagSuffix}${depTag}${foldMarker}`);
    if (hasDoc) {
      lines.push(`${indent}  - Doc: \`${escapeInline(node.doc)}\``);
    }
    if (hasNote) {
      lines.push(`${indent}  - Note: ${escapeInline(node.note)}`);
    }
  }

  for (const root of roots) {
    const meta = STATUS_META[root.computedStatus] || STATUS_META.todo;
    const title = formatTitle(root.title, root.computedStatus);
    const prioTag = root.priority ? ` [${root.priority}]` : "";
    const tagSuffix = formatMarkmapTags(root.tags);
    const shouldFold = root.fold || root.computedStatus === "done" || root.computedStatus === "dropped";
    const foldMarker = shouldFold ? " <!-- markmap: fold -->" : "";
    const progress = root.isParent ? ` (\`${root.doneCount}/${root.totalCount}\`)` : "";

    lines.push(`## ${meta.icon} ${root.id}${prioTag} ${title}${tagSuffix}${progress}${foldMarker}`);
    if (root.children.length > 0) {
      if (root.doc) lines.push(`- Doc: \`${escapeInline(root.doc)}\``);
      for (const child of root.children) {
        renderChild(child, 0);
      }
    } else {
      if (root.doc) lines.push(`- Doc: \`${escapeInline(root.doc)}\``);
      if (root.note) lines.push(`- Note: ${escapeInline(root.note)}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

function saveAndBuild(paths, data) {
  if (data[EXPECTED_VERSION] !== undefined) {
    const current = loadData(paths).updatedAt;
    if (current !== data[EXPECTED_VERSION]) {
      const err = new Error("Tasks changed on disk; refresh before saving.");
      err.statusCode = 409;
      err.currentUpdatedAt = current;
      throw err;
    }
  }
  data.updatedAt = nowLocalIso(data.updatedAt);
  validateData(data);
  const tree = buildTree(data);
  const tasksJson = JSON.stringify(data, null, 2) + "\n";
  const markmapMd = renderMarkmap(data);
  writeFileAtomic(paths.tasksPath, tasksJson);
  writeFileAtomic(paths.markmapPath, markmapMd);
  return tree;
}

function nextChildId(data, parentId) {
  if (parentId === null) {
    let maxN = 0;
    for (const t of data.tasks) {
      if (t.parent === null) {
        const m = /^P(\d+)$/.exec(t.id);
        if (m) maxN = Math.max(maxN, Number(m[1]));
      }
    }
    return `P${maxN + 1}`;
  }

  let maxSub = 0;
  const escaped = parentId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escaped}\\.(\\d+)$`);
  for (const t of data.tasks) {
    if (t.parent === parentId) {
      const m = pattern.exec(t.id);
      if (m) maxSub = Math.max(maxSub, Number(m[1]));
    }
  }
  return `${parentId}.${maxSub + 1}`;
}

function insertAfterSubtree(tasks, parentId, newTask) {
  if (parentId === null) {
    tasks.push(newTask);
    return;
  }
  const descendants = new Set([parentId]);
  let insertIdx = -1;
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    if (t.id === parentId) {
      insertIdx = i;
    } else if (t.parent !== null && descendants.has(t.parent)) {
      descendants.add(t.id);
      insertIdx = i;
    }
  }
  if (insertIdx === -1) tasks.push(newTask);
  else tasks.splice(insertIdx + 1, 0, newTask);
}

function applySetStatus(paths, data, id, status, note, priority, dependsRaw, assigneeRaw) {
  const tree = buildTree(data);
  const node = tree.nodesById.get(id);
  if (!node) throw new Error(`Task not found: ${id}`);
  if (node.isParent) throw new Error(`Task ${id} is a parent node; update its leaf children instead.`);
  if (!VALID_STATUSES.includes(status)) {
    throw new Error(`Invalid status "${status}". Allowed: ${VALID_STATUSES.join(", ")}`);
  }
  const target = data.tasks.find((t) => t.id === id);
  target.status = status;
  if (typeof note === "string") target.note = note.trim();
  if (priority !== undefined) {
    const cleanPrio = normalizePriority(priority);
    if (cleanPrio === null) delete target.priority;
    else target.priority = cleanPrio;
  }
  if (dependsRaw !== undefined) {
    const deps = normalizeDepends(dependsRaw);
    if (deps.length === 0) delete target.dependsOn;
    else target.dependsOn = deps;
  }
  if (assigneeRaw !== undefined) {
    const assignee = normalizeAssignee(assigneeRaw);
    if (assignee) target.assignee = assignee;
    else delete target.assignee;
  }
  return saveAndBuild(paths, data);
}

function applySetNote(paths, data, id, note) {
  const target = data.tasks.find((t) => t.id === id);
  if (!target) throw new Error(`Task not found: ${id}`);
  target.note = typeof note === "string" ? note.trim() : "";
  return saveAndBuild(paths, data);
}

function appendTask(data, parentArg, title, opts = {}) {
  const cleanTitle = typeof title === "string" ? title.trim() : "";
  if (!cleanTitle) throw new Error("Task title cannot be empty.");
  const parentId = !parentArg || parentArg === "root" ? null : parentArg;
  if (parentId !== null) {
    const parentTask = data.tasks.find((t) => t.id === parentId);
    if (!parentTask) throw new Error(`Parent task not found: ${parentId}`);
    // Converting a leaf into a parent clears its manual status so it aggregates children.
    parentTask.status = null;
    delete parentTask.assignee;
  }

  const newId = opts.id ? opts.id.trim() : nextChildId(data, parentId);
  if (data.tasks.some((t) => t.id === newId)) throw new Error(`Task id already exists: ${newId}`);

  const status = opts.status ? opts.status.trim() : "todo";
  if (!VALID_STATUSES.includes(status)) {
    throw new Error(`Invalid status "${status}". Allowed: ${VALID_STATUSES.join(", ")}`);
  }

  const priority = normalizePriority(opts.priority);
  const deps = normalizeDepends(opts.depends);
  const tags = normalizeTags(opts.tags);
  const doc = normalizeDoc(opts.doc);
  const newTask = {
    id: newId,
    parent: parentId,
    title: cleanTitle,
    status,
    note: typeof opts.note === "string" ? opts.note.trim() : ""
  };
  if (priority !== null) newTask.priority = priority;
  if (deps && deps.length > 0) newTask.dependsOn = deps;
  if (tags && tags.length > 0) newTask.tags = tags;
  if (doc) newTask.doc = doc;
  const assignee = normalizeAssignee(opts.assignee);
  if (assignee) newTask.assignee = assignee;
  if (opts.fold) newTask.fold = true;

  insertAfterSubtree(data.tasks, parentId, newTask);
  return newTask;
}

function applyAddTask(paths, data, parentArg, title, opts = {}) {
  const newTask = appendTask(data, parentArg, title, opts);
  const tree = saveAndBuild(paths, data);
  return { newTask, tree };
}

function detectImportFormat(source, raw, formatFlag) {
  const format = String(formatFlag === undefined ? "auto" : formatFlag).trim().toLowerCase();
  if (!["auto", "md", "json"].includes(format)) {
    throw new Error(`Invalid format "${formatFlag}". Allowed: auto, md, json`);
  }
  if (format !== "auto") return format;
  const extension = source === "-" ? "" : path.extname(source).toLowerCase();
  if (extension === ".json") return "json";
  if (extension === ".md" || extension === ".markdown") return "md";
  const clean = raw.replace(/^\uFEFF/, "").trimStart();
  return clean.startsWith("[") || clean.startsWith("{") ? "json" : "md";
}

function replaceOutsideInlineCode(text, pattern, replacement) {
  let output = "";
  let plainStart = 0;
  let cursor = 0;
  while (cursor < text.length) {
    const openStart = text.indexOf("`", cursor);
    if (openStart < 0) break;
    let openEnd = openStart + 1;
    while (text[openEnd] === "`") openEnd++;
    const delimiterLength = openEnd - openStart;
    let searchFrom = openEnd;
    let closeStart = -1;
    let closeEnd = -1;
    while (searchFrom < text.length) {
      const candidate = text.indexOf("`", searchFrom);
      if (candidate < 0) break;
      let candidateEnd = candidate + 1;
      while (text[candidateEnd] === "`") candidateEnd++;
      if (candidateEnd - candidate === delimiterLength) {
        closeStart = candidate;
        closeEnd = candidateEnd;
        break;
      }
      searchFrom = candidateEnd;
    }
    if (closeStart < 0) {
      cursor = openEnd;
      continue;
    }
    output += text.slice(plainStart, openStart).replace(pattern, replacement);
    output += text.slice(openStart, closeEnd);
    plainStart = closeEnd;
    cursor = closeEnd;
  }
  return output + text.slice(plainStart).replace(pattern, replacement);
}

function parseMarkdownImport(raw) {
  const roots = [];
  const stack = [];
  let fence = null;
  const lines = raw.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (fence) {
      const closing = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closing && closing[1][0] === fence.marker && closing[1].length >= fence.length) fence = null;
      continue;
    }
    const opening = /^[ ]{0,3}(`{3,}|~{3,})/.exec(line);
    if (opening) {
      fence = { marker: opening[1][0], length: opening[1].length };
      continue;
    }
    if (/^[ ]{0,3}#{1,6}(?:[ \t]+|$)/.test(line)) {
      stack.length = 0;
      continue;
    }
    const match = /^([ \t]*)- \[([ xX])\][ \t]*(.*)$/.exec(line);
    if (!match) continue;
    const indent = match[1].replace(/\t/g, "    ").length;
    let text = match[3].trim();
    const priorities = [];
    text = replaceOutsideInlineCode(text, /(^|[ \t])\[P([012])\](?=$|[ \t])/gi, (whole, prefix, priority) => {
      priorities.push(`P${priority}`);
      return prefix;
    });
    if (new Set(priorities).size > 1) {
      throw new Error(`Markdown line ${index + 1} has multiple conflicting priorities.`);
    }
    const tags = [];
    text = replaceOutsideInlineCode(text, /(^|[ \t])#([\p{L}\p{N}_-]+)(?=$|[ \t])/gu, (whole, prefix, tag) => {
      if (/^\d+$/.test(tag)) return whole;
      tags.push(tag);
      return prefix;
    });
    const title = text.replace(/\s+/g, " ").trim();
    if (!title) throw new Error(`Markdown line ${index + 1} has an empty task title.`);
    const node = {
      title,
      status: match[2] === " " ? "todo" : "done",
      priority: priorities[0],
      tags,
      children: []
    };
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    if (stack.length === 0) roots.push(node);
    else stack[stack.length - 1].node.children.push(node);
    stack.push({ indent, node });
  }
  if (roots.length === 0) throw new Error("No Markdown checkbox tasks found.");
  return roots;
}

function parseJsonImport(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (err) {
    throw new Error(`Invalid import JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const items = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" && Array.isArray(parsed.tasks) ? parsed.tasks : null;
  if (!items) throw new Error("JSON import must be an array or an object with a tasks array.");
  if (items.length === 0) throw new Error("JSON import contains no tasks.");

  function parseNode(item, location) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`${location} must be a task object.`);
    }
    if (typeof item.title !== "string" || !item.title.trim()) {
      throw new Error(`${location}.title must be a non-empty string.`);
    }
    if (item.children !== undefined && !Array.isArray(item.children)) {
      throw new Error(`${location}.children must be an array.`);
    }
    const hasChildren = Array.isArray(item.children) && item.children.length > 0;
    if (item.status === null && !hasChildren) {
      throw new Error(`${location}.status must not be null for a leaf task.`);
    }
    if (item.status !== undefined && item.status !== null && typeof item.status !== "string") {
      throw new Error(`${location}.status must be a string, or null for a parent with children.`);
    }
    const status = typeof item.status === "string" ? item.status.trim() : "todo";
    if (!VALID_STATUSES.includes(status)) {
      throw new Error(`${location}.status is invalid: ${item.status}`);
    }
    for (const field of ["priority", "doc"]) {
      if (item[field] !== undefined && item[field] !== null && typeof item[field] !== "string") {
        throw new Error(`${location}.${field} must be a string or null.`);
      }
    }
    for (const field of ["tags", "dependsOn"]) {
      const value = item[field];
      if (value === undefined || value === null) continue;
      if (typeof value === "string") continue;
      if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
        throw new Error(`${location}.${field} must be a string, a string array, or null.`);
      }
    }
    if (item.note !== undefined && item.note !== null && typeof item.note !== "string") {
      throw new Error(`${location}.note must be a string or null.`);
    }
    return {
      title: item.title.trim(),
      status,
      priority: item.priority,
      tags: item.tags,
      doc: item.doc,
      dependsOn: item.dependsOn,
      note: item.note,
      children: (item.children || []).map((child, index) => parseNode(child, `${location}.children[${index}]`))
    };
  }

  return items.map((item, index) => parseNode(item, `tasks[${index}]`));
}

function applyImportTasks(paths, data, parentArg, roots, opts = {}) {
  const created = [];
  function appendNode(node, parentId, depth) {
    const itemDoc = normalizeDoc(node.doc);
    const doc = depth === 0 && !itemDoc ? opts.doc : node.doc;
    const newTask = appendTask(data, parentId, node.title, {
      status: node.status,
      priority: node.priority,
      depends: node.dependsOn,
      tags: node.tags,
      doc,
      note: node.note
    });
    const previewTask = {
      id: newTask.id,
      title: newTask.title,
      depth,
      status: newTask.status,
      priority: newTask.priority || null,
      tags: [...(newTask.tags || [])],
      doc: newTask.doc || null
    };
    created.push(previewTask);
    for (const child of node.children) appendNode(child, newTask.id, depth + 1);
    previewTask.status = newTask.status;
  }
  for (const root of roots) appendNode(root, parentArg, 0);
  validateData(data);
  const summary = {
    dryRun: Boolean(opts.dryRun),
    parent: parentArg === "root" ? null : parentArg,
    count: created.length,
    tasks: created.map(({ id, title, depth }) => ({ id, title, depth }))
  };
  if (opts.dryRun) return { summary, preview: created, tree: null };
  return { summary, preview: created, tree: saveAndBuild(paths, data) };
}

function applyEditTask(paths, data, id, opts = {}) {
  const tree = buildTree(data);
  const node = tree.nodesById.get(id);
  if (!node) throw new Error(`Task not found: ${id}`);
  const target = data.tasks.find((t) => t.id === id);

  if (opts.title !== undefined) {
    const cleanTitle = typeof opts.title === "string" ? opts.title.trim() : "";
    if (!cleanTitle) throw new Error("Task title cannot be empty.");
    target.title = cleanTitle;
  }
  if (opts.status !== undefined && opts.status !== null && opts.status !== "") {
    if (node.isParent) throw new Error(`Task ${id} is a parent node; update its leaf children instead.`);
    if (!VALID_STATUSES.includes(opts.status)) {
      throw new Error(`Invalid status "${opts.status}". Allowed: ${VALID_STATUSES.join(", ")}`);
    }
    target.status = opts.status;
  }
  if (opts.priority !== undefined) {
    const cleanPrio = normalizePriority(opts.priority);
    if (cleanPrio === null) delete target.priority;
    else target.priority = cleanPrio;
  }
  if (opts.depends !== undefined) {
    const deps = normalizeDepends(opts.depends);
    if (deps.length === 0) delete target.dependsOn;
    else target.dependsOn = deps;
  }
  if (opts.note !== undefined) {
    target.note = typeof opts.note === "string" ? opts.note.trim() : "";
  }
  if (opts.tags !== undefined) {
    const tags = normalizeTags(opts.tags);
    if (tags.length === 0) delete target.tags;
    else target.tags = tags;
  }
  if (opts.doc !== undefined) {
    const doc = normalizeDoc(opts.doc);
    if (!doc) delete target.doc;
    else target.doc = doc;
  }
  if (opts.assignee !== undefined) {
    if (node.isParent) throw new Error(`Parent task ${id} cannot have an assignee.`);
    const assignee = normalizeAssignee(opts.assignee);
    if (assignee) target.assignee = assignee;
    else delete target.assignee;
  }
  if (opts.fold !== undefined) {
    if (opts.fold) target.fold = true;
    else delete target.fold;
  }
  return saveAndBuild(paths, data);
}

function applyRemoveTask(paths, data, id, opts = {}) {
  const target = data.tasks.find((t) => t.id === id);
  if (!target) throw new Error(`Task not found: ${id}`);

  const toDelete = new Set([id]);
  let added = true;
  while (added) {
    added = false;
    for (const t of data.tasks) {
      if (t.parent !== null && toDelete.has(t.parent) && !toDelete.has(t.id)) {
        toDelete.add(t.id);
        added = true;
      }
    }
  }

  if (toDelete.size > 1 && !opts.force) {
    throw new Error(`Task ${id} has ${toDelete.size - 1} descendant(s). Pass --force to delete the subtree.`);
  }

  const refs = data.tasks
    .filter((t) => !toDelete.has(t.id) && Array.isArray(t.dependsOn) && t.dependsOn.some((d) => toDelete.has(d)))
    .map((t) => t.id);
  if (refs.length > 0 && !opts.force) {
    throw new Error(
      `Task ${id} is referenced in dependsOn by: ${refs.join(", ")}. Pass --force to delete and clean references.`
    );
  }

  data.tasks = data.tasks.filter((t) => !toDelete.has(t.id));
  for (const t of data.tasks) {
    if (Array.isArray(t.dependsOn)) {
      t.dependsOn = t.dependsOn.filter((d) => !toDelete.has(d));
      if (t.dependsOn.length === 0) delete t.dependsOn;
    }
  }

  if (target.parent !== null) {
    const hasRemainingSiblings = data.tasks.some((t) => t.parent === target.parent);
    if (!hasRemainingSiblings) {
      const parentTask = data.tasks.find((t) => t.id === target.parent);
      if (parentTask && parentTask.status === null) {
        parentTask.status = "todo";
      }
    }
  }

  return { removedIds: Array.from(toDelete), tree: saveAndBuild(paths, data) };
}

function applySplitTask(paths, data, id, subTitles) {
  const cleanTitles = subTitles.map((s) => String(s || "").trim()).filter(Boolean);
  if (cleanTitles.length < 2) throw new Error("Split requires at least 2 non-empty child titles.");
  const parentTask = data.tasks.find((t) => t.id === id);
  if (!parentTask) throw new Error(`Task not found: ${id}`);
  parentTask.status = null;
  delete parentTask.assignee;

  const created = [];
  for (const subTitle of cleanTitles) {
    const childId = nextChildId(data, id);
    const child = { id: childId, parent: id, title: subTitle, status: "todo", note: "" };
    insertAfterSubtree(data.tasks, id, child);
    created.push(child);
  }
  const tree = saveAndBuild(paths, data);
  return { created, tree };
}

function parseFlags(args) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (arg === "-h") {
      flags.help = true;
      continue;
    }
    if (arg === "-v") {
      flags.version = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        const val = arg.slice(eqIdx + 1);
        flags[key] = val;
      } else {
        const key = arg.slice(2);
        if (BOOLEAN_FLAGS.has(key)) {
          flags[key] = true;
        } else {
          const val = args[i + 1];
          if (val === undefined) throw new Error(`Missing value for flag --${key}`);
          flags[key] = val;
          i++;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function printTree(tree, filters = {}) {
  const filterStatus = filters.status || null;
  const filterPriority = filters.priority || null;
  const filterTag = filters.tag ? String(filters.tag).trim().replace(/^#+/, "").toLowerCase() : null;
  const filterSearch = filters.search ? String(filters.search).trim().toLowerCase() : null;
  const filterAssignee = filters.assignee ? String(filters.assignee).trim().toLowerCase() : null;
  const hasFilter = Boolean(filterStatus || filterPriority || filterTag || filterSearch || filterAssignee);

  function matchesSelf(node) {
    if (filterStatus && node.computedStatus !== filterStatus) return false;
    if (filterPriority && node.priority !== filterPriority) return false;
    if (filterTag && !node.tags.some((t) => t.toLowerCase() === filterTag)) return false;
    if (filterAssignee && (node.assignee || "").toLowerCase() !== filterAssignee) return false;
    if (filterSearch) {
      const hay = [node.id, node.title, node.note, node.doc, node.assignee, ...node.tags].join(" ").toLowerCase();
      if (!hay.includes(filterSearch)) return false;
    }
    return true;
  }

  function hasMatchingSubtree(node) {
    if (matchesSelf(node)) return true;
    return node.children.some(hasMatchingSubtree);
  }

  console.log(`${tree.roots.length} stages | Progress: ${tree.projectDone}/${tree.projectTotal}`);
  function walk(node, depth) {
    if (hasFilter && !hasMatchingSubtree(node)) return;
    const indent = "  ".repeat(depth);
    const meta = STATUS_META[node.computedStatus] || STATUS_META.todo;
    const prio = node.priority ? ` [${node.priority}]` : "";
    const tagStr = node.tags.length > 0 ? ` [${node.tags.map((t) => `#${t}`).join(",")}]` : "";
    const docStr = node.doc ? ` (doc: ${node.doc})` : "";
    const assigneeStr = node.assignee ? ` (assignee: ${node.assignee})` : "";
    const deps = node.dependsOn.length > 0 ? ` (after: ${node.dependsOn.join(",")})` : "";
    const progress = node.isParent ? ` (${node.doneCount}/${node.totalCount})` : "";
    const noteText = node.note ? ` — ${node.note}` : "";
    console.log(`${indent}${meta.icon} ${node.id}${prio} ${node.title}${tagStr}${docStr}${assigneeStr}${deps}${progress}${noteText}`);
    for (const child of node.children) walk(child, depth + 1);
  }
  for (const root of tree.roots) walk(root, 0);
}

function serializeTreeForApi(data, tree) {
  function mapNode(node) {
    return {
      id: node.id,
      parent: node.parent,
      title: node.title,
      priority: node.priority,
      dependsOn: node.dependsOn,
      tags: node.tags,
      doc: node.doc,
      isReady: node.isReady,
      status: node.status,
      computedStatus: node.computedStatus,
      isParent: node.isParent,
      doneCount: node.doneCount,
      totalCount: node.totalCount,
      note: node.note,
      ...(node.assignee ? { assignee: node.assignee } : {}),
      fold: node.fold,
      children: node.children.map(mapNode)
    };
  }
  return {
    project: data.project,
    updatedAt: data.updatedAt,
    projectDone: tree.projectDone,
    projectTotal: tree.projectTotal,
    allTags: tree.allTags,
    counts: tree.counts,
    roots: tree.roots.map(mapNode)
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON body."));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function detectImageContentType(buf, fileName = "") {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (fileName.endsWith(".svg")) {
    return "image/svg+xml; charset=utf-8";
  }
  return "application/octet-stream";
}

function loadUiHtml(defaultLang = "auto", csrfToken = "") {
  const uiPath = path.join(RESOURCES_DIR, "ui.html");
  if (!fs.existsSync(uiPath)) {
    return `<!doctype html><html><body style="font-family:system-ui;padding:24px;"><h2>slim-pm</h2><p>Missing UI template: ${uiPath}</p></body></html>`;
  }
  const safeLang = defaultLang === "zh" || defaultLang === "en" ? defaultLang : "auto";
  const safeToken = String(csrfToken || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return fs
    .readFileSync(uiPath, "utf8")
    .replace(/data-default-lang="[^"]*"/, `data-default-lang="${safeLang}"`)
    .replace(/data-csrf="[^"]*"/, `data-csrf="${safeToken}"`);
}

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

function countFileLines(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  if (!raw) return 0;
  return raw.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

function pathIsInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function doctorCheck(id, status, message, details = undefined) {
  return details === undefined ? { id, status, message } : { id, status, message, ...details };
}

function inspectDocLineCaps(paths) {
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

function inspectDocLinks(paths, data) {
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

function inspectDecisionFormat(paths) {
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

function inspectMarkmapSync(paths, data) {
  try {
    const markmapPath = path.relative(paths.rootDir, paths.markmapPath).replace(/\\/g, "/");
    if (!fs.existsSync(paths.markmapPath) || !fs.statSync(paths.markmapPath).isFile()) {
      return doctorCheck("markmap-sync", "warning", `Missing ${markmapPath}; run "pm.mjs build" to regenerate it.`);
    }
    const current = fs.readFileSync(paths.markmapPath, "utf8");
    if (current.replace(/\r\n/g, "\n") !== renderMarkmap(data)) {
      return doctorCheck("markmap-sync", "warning", `${markmapPath} is stale; run "pm.mjs build" to regenerate it.`);
    }
    return doctorCheck("markmap-sync", "pass", "roadmap.markmap.md matches tasks.json.");
  } catch (err) {
    return doctorCheck("markmap-sync", "warning", `Cannot inspect roadmap.markmap.md: ${err.message}`);
  }
}

function runDoctor(paths, strict) {
  const checks = [];
  let data = null;
  try {
    data = loadData(paths);
    checks.push(doctorCheck("tasks-valid", "pass", "tasks.json exists and passes validation."));
  } catch (err) {
    checks.push(doctorCheck("tasks-valid", "error", err.message));
  }

  checks.push(inspectDocLineCaps(paths));
  checks.push(data ? inspectDocLinks(paths, data) : doctorCheck("doc-links", "skipped", "Skipped because tasks.json is invalid."));
  checks.push(inspectDecisionFormat(paths));
  checks.push(data ? inspectMarkmapSync(paths, data) : doctorCheck("markmap-sync", "skipped", "Skipped because tasks.json is invalid."));

  const errors = checks.filter((check) => check.status === "error");
  const warnings = checks.filter((check) => check.status === "warning");
  return { ok: errors.length === 0 && (!strict || warnings.length === 0), errors, warnings, checks };
}

function printDoctorReport(report) {
  const icons = { pass: "✅", warning: "⚠️", error: "❌", skipped: "⚠️" };
  for (const check of report.checks) {
    console.log(`${icons[check.status]} ${check.id}: ${check.message}`);
  }
  const errorCount = report.errors.length;
  const warningCount = report.warnings.length;
  console.log(`[slim-pm] Doctor: ${report.checks.length} checks, ${errorCount} errors, ${warningCount} warnings.`);
}

function listProjectDocs(paths) {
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

function normalizeInstallRequest(body) {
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

function normalizeDecisionText(raw, field) {
  if (typeof raw !== "string") throw new Error(`Decision ${field} is required.`);
  const clean = raw.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (!clean) throw new Error(`Decision ${field} is required.`);
  return clean;
}

function appendDecision(paths, data, body, options = {}) {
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

function readSafeProjectDoc(paths, requestedFile) {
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

function assertSafePostRequest(req, expectedToken, expectedPort) {
  const contentType = String(req.headers["content-type"] || "").trim().toLowerCase();
  if (!contentType.startsWith("application/json")) {
    const err = new Error("Forbidden: Content-Type must be application/json.");
    err.statusCode = 403;
    throw err;
  }
  const reqHost = String(req.headers.host || "").trim().toLowerCase();
  const allowedHosts = new Set([`127.0.0.1:${expectedPort}`, `localhost:${expectedPort}`]);
  if (!allowedHosts.has(reqHost)) {
    const err = new Error("Forbidden: invalid Host header.");
    err.statusCode = 403;
    throw err;
  }
  if (req.headers.origin !== undefined) {
    let originUrl;
    try {
      originUrl = new URL(String(req.headers.origin));
    } catch {
      const err = new Error("Forbidden: cross-origin request rejected.");
      err.statusCode = 403;
      throw err;
    }
    const isLocalHost = originUrl.hostname === "127.0.0.1" || originUrl.hostname === "localhost";
    const isHttp = originUrl.protocol === "http:" || originUrl.protocol === "https:";
    if (!isHttp || !isLocalHost || originUrl.host.toLowerCase() !== reqHost) {
      const err = new Error("Forbidden: cross-origin request rejected.");
      err.statusCode = 403;
      throw err;
    }
  }
  if (req.headers["sec-fetch-site"] !== undefined) {
    const fetchSite = String(req.headers["sec-fetch-site"]).trim().toLowerCase();
    if (fetchSite !== "same-origin" && fetchSite !== "none") {
      const err = new Error("Forbidden: cross-site request rejected.");
      err.statusCode = 403;
      throw err;
    }
  }
  const supplied = String(req.headers["x-slim-pm-token"] || "");
  const expectedBuf = Buffer.from(String(expectedToken || ""), "utf8");
  const suppliedBuf = Buffer.from(supplied, "utf8");
  if (
    expectedBuf.length === 0 ||
    suppliedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    const err = new Error("Forbidden: invalid or missing CSRF token.");
    err.statusCode = 403;
    throw err;
  }
}

function startUiServer(paths, port = 4173, allowFallback = false, defaultLang = "auto") {
  const requestedPort = port;
  let currentPort = port;
  const maxFallbackPort = Math.min(65535, port + 20);
  const csrfToken = crypto.randomBytes(24).toString("hex");
  const installPreviews = new Map();
  const decisionPreviews = new Map();
  const removeExpiredPreviews = (previews) => {
    const now = Date.now();
    for (const [id, preview] of previews) {
      if (preview.expiresAt <= now) previews.delete(id);
    }
  };
  const server = http.createServer(async (req, res) => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr && addr.port ? addr.port : currentPort;
    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${actualPort}`);
    try {
      if (req.method === "GET" && reqUrl.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(loadUiHtml(defaultLang, csrfToken));
        return;
      }
      if (req.method === "GET" && reqUrl.pathname === "/assets/logo") {
        for (const name of ["logo.png", "logo.svg"]) {
          const logoPath = path.join(RESOURCES_DIR, name);
          if (fs.existsSync(logoPath) && fs.statSync(logoPath).isFile()) {
            const buf = fs.readFileSync(logoPath);
            res.writeHead(200, {
              "Content-Type": detectImageContentType(buf, name),
              "Cache-Control": "public, max-age=3600"
            });
            res.end(buf);
            return;
          }
        }
        sendJson(res, 404, { error: "Logo not found" });
        return;
      }
      if (req.method === "GET" && reqUrl.pathname === "/api/docs") {
        sendJson(res, 200, listProjectDocs(paths));
        return;
      }
      if (req.method === "GET" && reqUrl.pathname === "/api/doc") {
        const fileParam = reqUrl.searchParams.get("file");
        sendJson(res, 200, readSafeProjectDoc(paths, fileParam));
        return;
      }
      if (req.method === "GET" && reqUrl.pathname === "/api/tasks") {
        const data = loadData(paths);
        sendJson(res, 200, serializeTreeForApi(data, buildTree(data)));
        return;
      }
      if (req.method === "GET" && reqUrl.pathname === "/api/next") {
        const data = loadData(paths);
        sendJson(res, 200, serializeNextPayload(buildTree(data)));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname.startsWith("/api/")) {
        assertSafePostRequest(req, csrfToken, actualPort);
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/install/preview") {
        const body = await readJsonBody(req);
        const install = normalizeInstallRequest(body);
        const summary = await installSkill(paths, { ...install, "dry-run": true });
        removeExpiredPreviews(installPreviews);
        const previewId = crypto.randomBytes(18).toString("hex");
        installPreviews.set(previewId, { request: install, expiresAt: Date.now() + 5 * 60 * 1000 });
        sendJson(res, 200, { previewId, ...summary });
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/install/apply") {
        const body = await readJsonBody(req);
        const install = normalizeInstallRequest(body);
        removeExpiredPreviews(installPreviews);
        const previewId = String(body.previewId || "");
        const preview = installPreviews.get(previewId);
        if (!preview || JSON.stringify(preview.request) !== JSON.stringify(install)) {
          const err = new Error("Install preview is missing, expired, or no longer matches these options.");
          err.statusCode = 409;
          throw err;
        }
        installPreviews.delete(previewId);
        const summary = await installSkill(paths, { ...install, "dry-run": false });
        sendJson(res, 200, summary);
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/decision/preview") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        const preview = appendDecision(paths, data, body, { preview: true });
        removeExpiredPreviews(decisionPreviews);
        const previewId = crypto.randomBytes(18).toString("hex");
        decisionPreviews.set(previewId, { body, markdown: preview.markdown, expiresAt: Date.now() + 5 * 60 * 1000 });
        sendJson(res, 200, { previewId, ...preview });
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/decision") {
        const body = await readJsonBody(req);
        removeExpiredPreviews(decisionPreviews);
        const previewId = String(body.previewId || "");
        const preview = decisionPreviews.get(previewId);
        if (!preview) {
          const err = new Error("Decision preview is missing or expired; preview the entry again.");
          err.statusCode = 409;
          throw err;
        }
        const data = loadData(paths);
        const saved = appendDecision(paths, data, preview.body, { expectedMarkdown: preview.markdown });
        decisionPreviews.delete(previewId);
        sendJson(res, 200, saved);
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/build") {
        const data = loadData(paths);
        sendJson(res, 200, serializeTreeForApi(data, saveAndBuild(paths, data)));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/set") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        checkExpectedVersion(data, body.expectedUpdatedAt);
        const tree = applySetStatus(paths, data, body.id, body.status, body.note, body.priority, body.depends, body.assignee);
        sendJson(res, 200, serializeTreeForApi(data, tree));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/note") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        checkExpectedVersion(data, body.expectedUpdatedAt);
        sendJson(res, 200, serializeTreeForApi(data, applySetNote(paths, data, body.id, body.note)));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/add") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        checkExpectedVersion(data, body.expectedUpdatedAt);
        const { tree } = applyAddTask(paths, data, body.parent, body.title, {
          id: body.id,
          status: body.status,
          priority: body.priority,
          depends: body.depends,
          tags: body.tags,
          doc: body.doc,
          note: body.note,
          assignee: body.assignee,
          fold: Boolean(body.fold)
        });
        sendJson(res, 200, serializeTreeForApi(data, tree));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/edit") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        checkExpectedVersion(data, body.expectedUpdatedAt);
        const tree = applyEditTask(paths, data, body.id, {
          title: body.title,
          status: body.status,
          priority: body.priority,
          depends: body.depends,
          tags: body.tags,
          doc: body.doc,
          note: body.note,
          assignee: body.assignee,
          fold: body.fold
        });
        sendJson(res, 200, serializeTreeForApi(data, tree));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/remove") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        checkExpectedVersion(data, body.expectedUpdatedAt);
        const { tree } = applyRemoveTask(paths, data, body.id, { force: Boolean(body.force) });
        sendJson(res, 200, serializeTreeForApi(data, tree));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/split") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        checkExpectedVersion(data, body.expectedUpdatedAt);
        const titles = Array.isArray(body.titles) ? body.titles : [];
        sendJson(res, 200, serializeTreeForApi(data, applySplitTask(paths, data, body.id, titles).tree));
        return;
      }
      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 400;
      sendJson(res, status, {
        error: err instanceof Error ? err.message : String(err),
        ...(err && err.currentUpdatedAt !== undefined ? { currentUpdatedAt: err.currentUpdatedAt } : {})
      });
    }
  });

  server.on("error", (err) => {
    if (err && err.code === "EADDRINUSE") {
      if (allowFallback && currentPort > 0 && currentPort < maxFallbackPort) {
        currentPort += 1;
        server.listen(currentPort, "127.0.0.1");
        return;
      }
      const hint = currentPort < 65535 ? ` Try --port ${currentPort + 1}.` : "";
      fail(`Port ${currentPort} is already in use.${hint}`);
    }
    fail(err instanceof Error ? err.message : String(err));
  });

  server.on("listening", () => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : currentPort;
    if (allowFallback && actualPort !== requestedPort) {
      console.log(`[slim-pm] Port ${requestedPort} is in use; using http://127.0.0.1:${actualPort} instead.`);
    }
    console.log(`[slim-pm] Local console running at http://127.0.0.1:${actualPort}`);
    console.log("[slim-pm] Press Ctrl+C to stop.");
  });

  server.listen(currentPort, "127.0.0.1");
}

function printHelp() {
  console.log(`slim-pm v${getPackageVersion()} — Zero-dependency PM + Doc Guard for AI Coding Agents

Usage:
  slim-pm <command> [args] [options]

Commands:
  install [--target auto|agents|claude|cursor|all] [--global] [--force] [--dry-run] [--json]
      Install slim-pm skill/rules into AI agent directories.
  init [--project "<name>"] [--force]
      Initialize docs/project/ (overview.md, decisions.md, tasks.json, roadmap.markmap.md).
  doctor [--json] [--strict] [--root <path>] [--dir <subpath>]
      Run read-only task, doc link, line cap, decision, and Markmap checks.
  next [--json]
      Show unblocked doing/todo leaf tasks sorted by doing -> P0 > P1 > P2.
  list [todo|doing|review|done|blocked|dropped] [--priority P0|P1|P2] [--tag <tag>] [--assignee <name>] [--search <kw>]
      Print the task tree (supports combinable filters).
  add <parentId|root> "<title>" [--priority P0|P1|P2] [--depends id1,id2] [--tags a,b] [--doc "..."] [--note "..."] [--assignee <name|none>] [--expected-updated-at <iso>] [--fold]
      Add a child task with auto-incremented ID.
  import <file|-> --parent <parentId|root> [--format auto|md|json] [--doc <path>] [--dry-run] [--json] [--expected-updated-at <iso>]
      Import generic Markdown checkboxes or JSON tasks with stdin and dry-run support.
  edit <id> [--title "..."] [--status ...] [--priority P0|P1|P2|none] [--depends a,b|none] [--tags a,b|none] [--doc "...|none"] [--note "..."] [--assignee <name|none>] [--expected-updated-at <iso>] [--fold|--unfold]
      Edit task fields (works on both parent and leaf tasks).
  remove <id> [--force] [--expected-updated-at <iso>]
      Remove a task (requires --force if it has children or dependents).
  set <id> <todo|doing|review|done|blocked|dropped> [--priority P0|P1|P2|none] [--depends a,b|none] [--note "..."] [--assignee <name|none>] [--expected-updated-at <iso>]
      Update a leaf task and rebuild roadmap.markmap.md.
  split <id> "<title1>" "<title2>" [title3...] [--expected-updated-at <iso>]
      Convert a leaf task into numbered subtasks.
  build
      Validate tasks.json and regenerate roadmap.markmap.md.
  ui [--port 4173] [--lang auto|zh|en]
      Launch the zero-dependency local web console.

Global Options:
  --root <path>     Workspace root directory (default: cwd)
  --dir <subpath>   Project docs directory (default: docs/project)
  -h, --help        Show this help message
  -v, --version     Show version number`);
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

function renderCursorRule(skillRaw) {
  const { description, body } = parseSkillMarkdown(skillRaw);
  const normalizedBody = body.replace(/node <skill-dir>\/scripts\/pm\.mjs/g, "npx slim-pm");
  return (
    `---\n` +
    `description: ${description}\n` +
    `alwaysApply: false\n` +
    `---\n\n` +
    `<!-- AUTO-GENERATED BY slim-pm install FROM SKILL.md -->\n\n` +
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

function writeManagedFile(destPath, content, opts) {
  const { force, dryRun, executable, summary, sourcePath } = opts;
  if (sourcePath && path.resolve(sourcePath) === path.resolve(destPath)) {
    summary.skipped.push(destPath);
    return;
  }
  const exists = fs.existsSync(destPath);
  if (exists && !force) {
    summary.skipped.push(destPath);
    return;
  }
  if (!dryRun) {
    writeFileAtomic(destPath, content);
    if (executable && process.platform !== "win32") {
      fs.chmodSync(destPath, 0o755);
    }
  }
  if (exists) {
    summary.updated.push(destPath);
  } else {
    summary.created.push(destPath);
  }
}

async function installSkill(paths, flags) {
  const skillSrcPath = path.join(PACKAGE_ROOT, "SKILL.md");
  if (!fs.existsSync(skillSrcPath)) {
    throw new Error(`Missing SKILL.md at ${skillSrcPath}`);
  }
  if (!fs.existsSync(__filename)) {
    throw new Error(`Missing script at ${__filename}`);
  }

  const skillRaw = fs.readFileSync(skillSrcPath, "utf8");
  const scriptRaw = fs.readFileSync(__filename, "utf8");
  const resourceEntries = [];
  if (fs.existsSync(RESOURCES_DIR)) {
    const names = fs.readdirSync(RESOURCES_DIR).sort();
    for (const name of names) {
      if (name.startsWith(".") || name.endsWith(".tmp")) continue;
      const fullPath = path.join(RESOURCES_DIR, name);
      if (fs.statSync(fullPath).isFile()) {
        resourceEntries.push({ name, fullPath, content: fs.readFileSync(fullPath) });
      }
    }
  }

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
    warnings: []
  };

  for (const target of targets) {
    if (target === "agents" || target === "claude") {
      const folderName = target === "agents" ? ".agents" : ".claude";
      const destDir = path.join(baseDir, folderName, "skills", "slim-pm");
      writeManagedFile(path.join(destDir, "SKILL.md"), skillRaw, {
        force,
        dryRun,
        executable: false,
        summary,
        sourcePath: skillSrcPath
      });
      writeManagedFile(path.join(destDir, "scripts", "pm.mjs"), scriptRaw, {
        force,
        dryRun,
        executable: true,
        summary,
        sourcePath: __filename
      });
      for (const entry of resourceEntries) {
        writeManagedFile(path.join(destDir, "resources", entry.name), entry.content, {
          force,
          dryRun,
          executable: false,
          summary,
          sourcePath: entry.fullPath
        });
      }
      summary.targets.push(target);
      continue;
    }

    if (target === "cursor") {
      if (isGlobal) {
        summary.warnings.push('Skipping "cursor": .cursor/rules/ is project-scoped (omit --global to install for Cursor).');
        continue;
      }
      const rulePath = path.join(paths.rootDir, ".cursor", "rules", "slim-pm.mdc");
      writeManagedFile(rulePath, renderCursorRule(skillRaw), {
        force,
        dryRun,
        executable: false,
        summary
      });
      summary.targets.push(target);
    }
  }

  return summary;
}

async function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs[0] === "-h" || rawArgs[0] === "--help" || rawArgs[0] === "help") {
    printHelp();
    return;
  }
  if (rawArgs[0] === "-v" || rawArgs[0] === "--version") {
    console.log(getPackageVersion());
    return;
  }

  const [cmd = "build", ...rest] = rawArgs;
  const { positionals, flags } = parseFlags(rest);
  if (flags.help) {
    printHelp();
    return;
  }
  if (flags.version) {
    console.log(getPackageVersion());
    return;
  }

  const paths = resolvePaths(flags);

  try {
    if (cmd === "install") {
      const res = await installSkill(paths, flags);
      if (flags.json) {
        console.log(JSON.stringify(res));
        return;
      }
      const tag = res.dryRun ? "[slim-pm][dry-run]" : "[slim-pm]";
      const targetText = res.targets.length > 0 ? res.targets.join(", ") : "none";
      console.log(
        `${tag} Install (${res.scope}, targets: ${targetText}) ` +
          `(created: ${res.created.length}, updated: ${res.updated.length}, skipped: ${res.skipped.length})`
      );
      for (const w of res.warnings) {
        console.warn(`${tag} Warning: ${w}`);
      }
      if (res.targets.length > 0) {
        console.log(`${tag} Next: ask your AI agent "Use slim-pm to initialize this project" or run "npx slim-pm init".`);
      }
      return;
    }

    if (cmd === "init") {
      const res = initProject(paths, flags);
      console.log(
        `[slim-pm] Initialized ${path.relative(paths.rootDir, paths.projectDir)} ` +
          `(created: ${res.created.length}, kept: ${res.skipped.length}, progress: ${res.tree.projectDone}/${res.tree.projectTotal})`
      );
      return;
    }

    if (cmd === "doctor") {
      const report = runDoctor(paths, Boolean(flags.strict));
      if (flags.json) console.log(JSON.stringify(report));
      else printDoctorReport(report);
      if (!report.ok) process.exitCode = 1;
      return;
    }

    if (cmd === "build") {
      const data = loadData(paths);
      const tree = saveAndBuild(paths, data);
      console.log(`[slim-pm] Built ${path.relative(paths.rootDir, paths.markmapPath)} (${tree.projectDone}/${tree.projectTotal} done)`);
      return;
    }

    if (cmd === "list") {
      const data = loadData(paths);
      const tree = buildTree(data);
      const filterStatus = positionals[0] || null;
      if (filterStatus && !VALID_STATUSES.includes(filterStatus)) {
        fail(`Invalid filter status: ${filterStatus}`);
      }
      printTree(tree, {
        status: filterStatus,
        priority: normalizePriority(flags.priority),
        tag: flags.tag,
        assignee: flags.assignee,
        search: flags.search
      });
      return;
    }

    if (cmd === "next") {
      const data = loadData(paths);
      const tree = buildTree(data);
      const ready = getReadyLeaves(tree);
      if (flags.json) {
        console.log(JSON.stringify(serializeNextPayload(tree)));
        return;
      }
      console.log(`Progress: ${tree.projectDone}/${tree.projectTotal} | Ready tasks: ${ready.length}`);
      ready.forEach((n, idx) => {
        const meta = STATUS_META[n.computedStatus] || STATUS_META.todo;
        const prio = n.priority ? ` [${n.priority}]` : "";
        const tagStr = n.tags.length > 0 ? ` [${n.tags.map((t) => `#${t}`).join(",")}]` : "";
        const prefix = idx === 0 ? "-> " : "   ";
        console.log(`${prefix}${meta.icon} ${n.id}${prio} ${n.title}${tagStr}${n.note ? ` — ${n.note}` : ""}`);
      });
      return;
    }

    if (cmd === "set") {
      const [id, status] = positionals;
      if (!id || !status) {
        fail('Usage: pm.mjs set <id> <status> [--priority P0|P1|P2|none] [--depends a,b|none] [--note "..."] [--assignee <name|none>] [--expected-updated-at <iso>]');
      }
      const data = loadData(paths);
      checkExpectedVersion(data, flags["expected-updated-at"]);
      const tree = applySetStatus(paths, data, id, status, flags.note, flags.priority, flags.depends, flags.assignee);
      console.log(`[slim-pm] Updated ${id} -> ${status}. Progress: ${tree.projectDone}/${tree.projectTotal}`);
      return;
    }

    if (cmd === "add") {
      const [parentArg, title] = positionals;
      if (!parentArg || !title) {
        fail('Usage: pm.mjs add <parentId|root> <title> [--id <id>] [--status <status>] [--priority P0|P1|P2] [--depends a,b] [--tags a,b] [--doc "..."] [--note "..."] [--assignee <name|none>] [--expected-updated-at <iso>] [--fold]');
      }
      const data = loadData(paths);
      checkExpectedVersion(data, flags["expected-updated-at"]);
      const { newTask, tree } = applyAddTask(paths, data, parentArg, title, flags);
      console.log(`[slim-pm] Added ${newTask.id} (${newTask.title}). Progress: ${tree.projectDone}/${tree.projectTotal}`);
      return;
    }

    if (cmd === "import") {
      const [source, extra] = positionals;
      const parentArg = flags.parent === undefined ? "" : String(flags.parent).trim();
      if (!source || extra !== undefined || !parentArg) {
        fail("Usage: pm.mjs import <file|-> --parent <parentId|root> [--format auto|md|json] [--doc <path>] [--dry-run] [--json] [--expected-updated-at <iso>]");
      }
      let raw = "";
      if (source === "-") {
        process.stdin.setEncoding("utf8");
        for await (const chunk of process.stdin) raw += chunk;
      } else {
        raw = fs.readFileSync(path.resolve(source), "utf8");
      }
      if (!raw.replace(/^\uFEFF/, "").trim()) fail("Import input is empty.");
      const format = detectImportFormat(source, raw, flags.format);
      const roots = format === "json" ? parseJsonImport(raw) : parseMarkdownImport(raw);
      const data = loadData(paths);
      checkExpectedVersion(data, flags["expected-updated-at"]);
      const { summary, preview, tree } = applyImportTasks(paths, data, parentArg, roots, {
        doc: flags.doc,
        dryRun: Boolean(flags["dry-run"])
      });
      if (flags.json) {
        console.log(JSON.stringify(summary));
        return;
      }
      const tag = summary.dryRun ? "[slim-pm][dry-run]" : "[slim-pm]";
      const action = summary.dryRun ? "Import preview" : "Imported";
      const progress = tree ? ` Progress: ${tree.projectDone}/${tree.projectTotal}` : "";
      console.log(`${tag} ${action} ${summary.count} task(s).${progress}`);
      for (const task of preview) {
        const status = task.status ?? "null";
        const priority = task.priority || "-";
        const tags = task.tags.length > 0 ? task.tags.map((item) => `#${item}`).join(",") : "-";
        const doc = task.doc || "-";
        console.log(`${"  ".repeat(task.depth + 1)}${task.id} ${task.title} [status=${status} priority=${priority} tags=${tags} doc=${doc}]`);
      }
      return;
    }

    if (cmd === "edit") {
      const [id] = positionals;
      if (!id) {
        fail('Usage: pm.mjs edit <id> [--title "..."] [--status ...] [--priority P0|P1|P2|none] [--depends a,b|none] [--tags a,b|none] [--doc "...|none"] [--note "..."] [--assignee <name|none>] [--expected-updated-at <iso>] [--fold|--unfold]');
      }
      if (flags.fold && flags.unfold) {
        fail("Cannot use --fold and --unfold together.");
      }
      const hasEditField =
        flags.title !== undefined ||
        flags.status !== undefined ||
        flags.priority !== undefined ||
        flags.depends !== undefined ||
        flags.tags !== undefined ||
        flags.doc !== undefined ||
        flags.note !== undefined ||
        flags.assignee !== undefined ||
        Boolean(flags.fold) ||
        Boolean(flags.unfold);
      if (!hasEditField) {
        fail('Usage: pm.mjs edit <id> requires at least one option (--title, --status, --priority, --depends, --tags, --doc, --note, --assignee, --fold, --unfold).');
      }
      const data = loadData(paths);
      checkExpectedVersion(data, flags["expected-updated-at"]);
      const tree = applyEditTask(paths, data, id, {
        title: flags.title,
        status: flags.status,
        priority: flags.priority,
        depends: flags.depends,
        tags: flags.tags,
        doc: flags.doc,
        note: flags.note,
        assignee: flags.assignee,
        fold: flags.fold ? true : (flags.unfold ? false : undefined)
      });
      console.log(`[slim-pm] Edited ${id}. Progress: ${tree.projectDone}/${tree.projectTotal}`);
      return;
    }

    if (cmd === "remove") {
      const [id] = positionals;
      if (!id) {
        fail("Usage: pm.mjs remove <id> [--force] [--expected-updated-at <iso>]");
      }
      const data = loadData(paths);
      checkExpectedVersion(data, flags["expected-updated-at"]);
      const { removedIds, tree } = applyRemoveTask(paths, data, id, { force: Boolean(flags.force) });
      console.log(`[slim-pm] Removed ${removedIds.join(", ")}. Progress: ${tree.projectDone}/${tree.projectTotal}`);
      return;
    }

    if (cmd === "split") {
      const [id, ...subTitles] = positionals;
      if (!id || subTitles.length < 2) {
        fail("Usage: pm.mjs split <id> <title1> <title2> [title3...] [--expected-updated-at <iso>]");
      }
      const data = loadData(paths);
      checkExpectedVersion(data, flags["expected-updated-at"]);
      const { created, tree } = applySplitTask(paths, data, id, subTitles);
      console.log(`[slim-pm] Split ${id} into ${created.map((c) => c.id).join(", ")}. Progress: ${tree.projectDone}/${tree.projectTotal}`);
      return;
    }

    if (cmd === "ui") {
      const hasExplicitPort = flags.port !== undefined;
      const port = hasExplicitPort ? Number(flags.port) : 4173;
      if (!Number.isInteger(port) || port < 0 || port > 65535) fail(`Invalid port: ${flags.port}`);
      const lang = flags.lang !== undefined ? String(flags.lang).trim().toLowerCase() : "auto";
      if (!["auto", "zh", "en"].includes(lang)) fail(`Invalid lang "${flags.lang}". Allowed: auto, zh, en`);
      startUiServer(paths, port, !hasExplicitPort, lang);
      return;
    }

    fail(`Unknown command "${cmd}". Available: install, init, doctor, next, build, list, set, add, import, edit, remove, split, ui`);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
