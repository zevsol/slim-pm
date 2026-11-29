#!/usr/bin/env node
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

const VALID_STATUSES = ["todo", "doing", "done", "blocked", "dropped"];
const VALID_PRIORITIES = ["P0", "P1", "P2"];
const VALID_INSTALL_TARGETS = ["agents", "claude", "cursor"];
const BOOLEAN_FLAGS = new Set(["fold", "force", "json", "dry-run", "global", "help", "version"]);
const PRIO_RANK = { P0: 0, P1: 1, P2: 2 };
const STATUS_META = {
  todo: { icon: "⬜", label: "Todo" },
  doing: { icon: "🚧", label: "Doing" },
  done: { icon: "✅", label: "Done" },
  blocked: { icon: "⛔", label: "Blocked" },
  dropped: { icon: "🗑️", label: "Dropped" }
};

const MAX_JSON_BYTES = 64 * 1024;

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
  fs.writeFileSync(tmpPath, content, "utf8");
  fs.renameSync(tmpPath, targetPath);
}

function nowLocalIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const tzOffsetMin = -d.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(tzOffsetMin);
  const hh = pad(Math.floor(absMin / 60));
  const mm = pad(absMin % 60);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${hh}:${mm}`
  );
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
      note: typeof t.note === "string" ? t.note.trim() : "",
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
    let allDropped = true;

    for (const child of node.children) {
      compute(child);
      done += child.doneCount;
      total += child.totalCount;
      if (child.computedStatus !== "dropped") allDropped = false;
      if (child.computedStatus === "blocked") hasBlocked = true;
      if (child.computedStatus === "doing") hasDoing = true;
    }

    node.doneCount = done;
    node.totalCount = total;

    if (allDropped) node.computedStatus = "dropped";
    else if (total > 0 && done === total) node.computedStatus = "done";
    else if (hasBlocked) node.computedStatus = "blocked";
    else if (hasDoing || done > 0) node.computedStatus = "doing";
    else node.computedStatus = "todo";
  }

  let projectDone = 0;
  let projectTotal = 0;
  for (const root of roots) {
    compute(root);
    projectDone += root.doneCount;
    projectTotal += root.totalCount;
  }

  for (const node of nodesById.values()) {
    if (!node.isParent && (node.computedStatus === "todo" || node.computedStatus === "doing")) {
      node.isReady = node.dependsOn.every((depId) => {
        const dep = nodesById.get(depId);
        return dep && dep.computedStatus === "done";
      });
    }
  }

  return { roots, nodesById, projectDone, projectTotal };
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

function escapeInline(text) {
  return text.replace(/\r?\n+/g, " ").trim();
}

function formatTitle(title, status) {
  const safe = escapeInline(title);
  return status === "dropped" ? `~~${safe}~~` : safe;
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
    const depTag = node.dependsOn.length > 0 ? ` *(after: ${node.dependsOn.join(", ")})*` : "";
    const shouldFold = node.fold || node.computedStatus === "done" || node.computedStatus === "dropped";

    if (node.isParent) {
      const foldMarker = shouldFold ? " <!-- markmap: fold -->" : "";
      lines.push(
        `${indent}- ${meta.icon} **${node.id}**${prioTag} ${title} (\`${node.doneCount}/${node.totalCount}\`)${foldMarker}`
      );
      for (const child of node.children) {
        renderChild(child, depth + 1);
      }
      return;
    }

    const hasNote = Boolean(node.note);
    const foldMarker = shouldFold || hasNote ? " <!-- markmap: fold -->" : "";
    lines.push(`${indent}- ${meta.icon} **${node.id}**${prioTag} ${title}${depTag}${foldMarker}`);
    if (hasNote) {
      lines.push(`${indent}  - Note: ${escapeInline(node.note)}`);
    }
  }

  for (const root of roots) {
    const meta = STATUS_META[root.computedStatus] || STATUS_META.todo;
    const title = formatTitle(root.title, root.computedStatus);
    const prioTag = root.priority ? ` [${root.priority}]` : "";
    const shouldFold = root.fold || root.computedStatus === "done" || root.computedStatus === "dropped";
    const foldMarker = shouldFold ? " <!-- markmap: fold -->" : "";
    const progress = root.isParent ? ` (\`${root.doneCount}/${root.totalCount}\`)` : "";

    lines.push(`## ${meta.icon} ${root.id}${prioTag} ${title}${progress}${foldMarker}`);
    if (root.children.length > 0) {
      for (const child of root.children) {
        renderChild(child, 0);
      }
    } else if (root.note) {
      lines.push(`- Note: ${escapeInline(root.note)}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

function saveAndBuild(paths, data) {
  data.updatedAt = nowLocalIso();
  validateData(data);
  writeFileAtomic(paths.tasksPath, JSON.stringify(data, null, 2) + "\n");
  writeFileAtomic(paths.markmapPath, renderMarkmap(data));
  return buildTree(data);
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

function applySetStatus(paths, data, id, status, note, priority, dependsRaw) {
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
  return saveAndBuild(paths, data);
}

function applySetNote(paths, data, id, note) {
  const target = data.tasks.find((t) => t.id === id);
  if (!target) throw new Error(`Task not found: ${id}`);
  target.note = typeof note === "string" ? note.trim() : "";
  return saveAndBuild(paths, data);
}

function applyAddTask(paths, data, parentArg, title, opts = {}) {
  const cleanTitle = typeof title === "string" ? title.trim() : "";
  if (!cleanTitle) throw new Error("Task title cannot be empty.");
  const parentId = !parentArg || parentArg === "root" ? null : parentArg;
  if (parentId !== null) {
    const parentTask = data.tasks.find((t) => t.id === parentId);
    if (!parentTask) throw new Error(`Parent task not found: ${parentId}`);
    // Converting a leaf into a parent clears its manual status so it aggregates children.
    parentTask.status = null;
  }

  const newId = opts.id ? opts.id.trim() : nextChildId(data, parentId);
  if (data.tasks.some((t) => t.id === newId)) throw new Error(`Task id already exists: ${newId}`);

  const status = opts.status ? opts.status.trim() : "todo";
  if (!VALID_STATUSES.includes(status)) {
    throw new Error(`Invalid status "${status}". Allowed: ${VALID_STATUSES.join(", ")}`);
  }

  const priority = normalizePriority(opts.priority);
  const deps = normalizeDepends(opts.depends);
  const newTask = {
    id: newId,
    parent: parentId,
    title: cleanTitle,
    status,
    note: typeof opts.note === "string" ? opts.note.trim() : ""
  };
  if (priority !== null) newTask.priority = priority;
  if (deps && deps.length > 0) newTask.dependsOn = deps;
  if (opts.fold) newTask.fold = true;

  insertAfterSubtree(data.tasks, parentId, newTask);
  const tree = saveAndBuild(paths, data);
  return { newTask, tree };
}

function applySplitTask(paths, data, id, subTitles) {
  const cleanTitles = subTitles.map((s) => String(s || "").trim()).filter(Boolean);
  if (cleanTitles.length < 2) throw new Error("Split requires at least 2 non-empty child titles.");
  const parentTask = data.tasks.find((t) => t.id === id);
  if (!parentTask) throw new Error(`Task not found: ${id}`);
  parentTask.status = null;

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

function printTree(tree, filterStatus = null, filterPriority = null) {
  console.log(`${tree.roots.length} stages | Progress: ${tree.projectDone}/${tree.projectTotal}`);
  function walk(node, depth) {
    const indent = "  ".repeat(depth);
    const meta = STATUS_META[node.computedStatus] || STATUS_META.todo;
    const matchesStatus = !filterStatus || node.computedStatus === filterStatus;
    const matchesPriority = !filterPriority || node.priority === filterPriority;
    if (matchesStatus && matchesPriority) {
      const prio = node.priority ? ` [${node.priority}]` : "";
      const deps = node.dependsOn.length > 0 ? ` (after: ${node.dependsOn.join(",")})` : "";
      const progress = node.isParent ? ` (${node.doneCount}/${node.totalCount})` : "";
      const noteText = node.note ? ` — ${node.note}` : "";
      console.log(`${indent}${meta.icon} ${node.id}${prio} ${node.title}${deps}${progress}${noteText}`);
    }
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
      isReady: node.isReady,
      status: node.status,
      computedStatus: node.computedStatus,
      isParent: node.isParent,
      doneCount: node.doneCount,
      totalCount: node.totalCount,
      note: node.note,
      fold: node.fold,
      children: node.children.map(mapNode)
    };
  }
  return {
    project: data.project,
    updatedAt: data.updatedAt,
    projectDone: tree.projectDone,
    projectTotal: tree.projectTotal,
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

const UI_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>slim-pm · 轻量任务控制台</title>
  <style>
    :root {
      --bg: #0f172a;
      --panel: #1e293b;
      --border: #334155;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #3b82f6;
      --ok: #10b981;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .wrap { max-width: 1020px; margin: 0 auto; padding: 20px 16px 48px; }
    header {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px;
      margin-bottom: 14px;
    }
    .top-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; }
    h1 { margin: 0; font-size: 18px; }
    .hint { color: var(--muted); font-size: 13px; margin-top: 6px; }
    .bar-wrap { margin-top: 10px; background: #0b1220; border-radius: 999px; height: 10px; overflow: hidden; }
    .bar-fill { height: 100%; background: var(--ok); transition: width .2s; }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
    }
    .filters, .actions { display: flex; flex-wrap: wrap; gap: 6px; }
    button {
      border: 1px solid var(--border);
      background: var(--panel);
      color: var(--text);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 13px;
      cursor: pointer;
    }
    button:hover { border-color: var(--accent); }
    button.active { background: var(--accent); border-color: var(--accent); color: #fff; }
    button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    .stage {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      margin-bottom: 12px;
      overflow: hidden;
    }
    .node-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      border-top: 1px solid rgba(51,65,85,.6);
    }
    .stage > .node-row:first-child { border-top: none; background: rgba(15,23,42,.35); }
    .node-main { display: flex; flex-direction: column; gap: 2px; min-width: 240px; flex: 1; }
    .node-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .id-tag {
      font-family: ui-monospace, Consolas, monospace;
      font-size: 12px;
      padding: 1px 6px;
      border-radius: 4px;
      background: #0b1220;
      color: #93c5fd;
    }
    .prio-tag, .dep-tag {
      font-family: ui-monospace, Consolas, monospace;
      font-size: 11px;
      font-weight: 600;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .prio-P0 { background: rgba(239,68,68,.2); color: #fca5a5; border: 1px solid rgba(239,68,68,.5); }
    .prio-P1 { background: rgba(245,158,11,.2); color: #fcd34d; border: 1px solid rgba(245,158,11,.5); }
    .prio-P2 { background: rgba(148,163,184,.18); color: #cbd5e1; border: 1px solid rgba(148,163,184,.4); }
    .dep-tag { background: rgba(59,130,246,.14); color: #93c5fd; border: 1px solid rgba(59,130,246,.35); font-weight: 400; }
    .prio-select {
      width: auto;
      padding: 3px 6px;
      font-size: 12px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: #0b1220;
      color: var(--text);
    }
    .badge { font-size: 12px; color: var(--muted); }
    .note { font-size: 12px; color: var(--muted); margin-left: 4px; }
    .dropped { text-decoration: line-through; opacity: .65; }
    .node-ctrl { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
    .st-btn { padding: 3px 7px; font-size: 12px; opacity: .75; }
    .st-btn.current { opacity: 1; font-weight: 600; border-color: #fff; }
    .st-todo.current { background: #475569; }
    .st-doing.current { background: #b45309; }
    .st-done.current { background: #047857; }
    .st-blocked.current { background: #b91c1c; }
    .st-dropped.current { background: #334155; }
    .toast {
      position: fixed;
      right: 16px;
      bottom: 16px;
      background: #0b1220;
      border: 1px solid var(--accent);
      padding: 8px 12px;
      border-radius: 8px;
      font-size: 13px;
      display: none;
    }
    dialog {
      background: var(--panel);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px;
      width: min(460px, 92vw);
    }
    dialog::backdrop { background: rgba(0,0,0,.6); }
    .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
    input, textarea, select {
      width: 100%;
      padding: 7px 9px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: #0b1220;
      color: var(--text);
      font: inherit;
    }
    .dlg-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="top-row">
        <h1 id="projectTitle">slim-pm</h1>
        <div id="summaryText" class="badge">Loading...</div>
      </div>
      <div class="bar-wrap"><div id="progressBar" class="bar-fill" style="width:0%"></div></div>
      <div class="hint">
        Changes save atomically to <code>tasks.json</code> and regenerate <code>roadmap.markmap.md</code>.
      </div>
    </header>

    <div class="toolbar">
      <div class="filters" id="filters"></div>
      <div class="actions">
        <button id="addRootBtn" class="primary">+ Add Stage</button>
        <button id="rebuildBtn">Rebuild Markmap</button>
      </div>
    </div>

    <div id="list"></div>
  </div>

  <div id="toast" class="toast"></div>

  <dialog id="modal">
    <form method="dialog" id="modalForm">
      <h3 id="modalTitle" style="margin:0 0 10px;font-size:16px;"></h3>
      <div id="modalFields"></div>
      <div class="dlg-actions">
        <button type="button" id="modalCancel">Cancel</button>
        <button type="submit" class="primary">Confirm</button>
      </div>
    </form>
  </dialog>

  <script>
    const STATUS_LIST = [
      { key: "todo", label: "⬜ Todo" },
      { key: "doing", label: "🚧 Doing" },
      { key: "done", label: "✅ Done" },
      { key: "blocked", label: "⛔ Blocked" },
      { key: "dropped", label: "🗑️ Drop" }
    ];
    const ICON_MAP = { todo: "⬜", doing: "🚧", done: "✅", blocked: "⛔", dropped: "🗑️" };
    let state = null;
    let currentFilter = "all";

    function toast(msg) {
      const el = document.getElementById("toast");
      el.textContent = msg;
      el.style.display = "block";
      clearTimeout(toast._t);
      toast._t = setTimeout(() => { el.style.display = "none"; }, 2200);
    }

    async function api(url, body) {
      const res = await fetch(url, body ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      } : undefined);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      return data;
    }

    function renderFilters() {
      const el = document.getElementById("filters");
      el.innerHTML = "";
      const items = [
        { key: "all", label: "All" },
        { key: "ready", label: "⚡ Next Ready" },
        ...STATUS_LIST
      ];
      for (const item of items) {
        const btn = document.createElement("button");
        btn.textContent = item.label;
        if (currentFilter === item.key) btn.className = "active";
        btn.onclick = () => { currentFilter = item.key; render(); };
        el.appendChild(btn);
      }
    }

    function matchesFilter(node) {
      if (currentFilter === "all") return true;
      if (currentFilter === "ready") {
        if (!node.isParent) return Boolean(node.isReady);
        return node.children.some(matchesFilter);
      }
      if (node.computedStatus === currentFilter) return true;
      return node.children.some(matchesFilter);
    }

    function openDialog(title, fieldsHtml, onSubmit) {
      const dlg = document.getElementById("modal");
      document.getElementById("modalTitle").textContent = title;
      document.getElementById("modalFields").innerHTML = fieldsHtml;
      const form = document.getElementById("modalForm");
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await onSubmit(new FormData(form));
          dlg.close();
        } catch (err) {
          alert(err.message);
        }
      };
      document.getElementById("modalCancel").onclick = () => dlg.close();
      dlg.showModal();
    }

    function createNodeRow(node, depth) {
      const row = document.createElement("div");
      row.className = "node-row";
      row.style.paddingLeft = (12 + depth * 20) + "px";

      const main = document.createElement("div");
      main.className = "node-main";

      const titleLine = document.createElement("div");
      titleLine.className = "node-title";

      const idSpan = document.createElement("span");
      idSpan.className = "id-tag";
      idSpan.textContent = node.id;

      const textSpan = document.createElement("span");
      textSpan.textContent = (ICON_MAP[node.computedStatus] || "⬜") + " " + node.title;
      if (node.computedStatus === "dropped") textSpan.className = "dropped";
      if (node.isParent) textSpan.style.fontWeight = "600";

      titleLine.appendChild(idSpan);
      if (node.priority) {
        const prioSpan = document.createElement("span");
        prioSpan.className = "prio-tag prio-" + node.priority;
        prioSpan.textContent = node.priority;
        titleLine.appendChild(prioSpan);
      }
      titleLine.appendChild(textSpan);

      if (Array.isArray(node.dependsOn) && node.dependsOn.length > 0) {
        const depSpan = document.createElement("span");
        depSpan.className = "dep-tag";
        depSpan.textContent = "after: " + node.dependsOn.join(", ");
        titleLine.appendChild(depSpan);
      }

      if (node.isParent) {
        const prog = document.createElement("span");
        prog.className = "badge";
        prog.textContent = "(" + node.doneCount + "/" + node.totalCount + ")";
        titleLine.appendChild(prog);
      }
      main.appendChild(titleLine);

      if (node.note) {
        const noteEl = document.createElement("div");
        noteEl.className = "note";
        noteEl.textContent = "Note: " + node.note;
        main.appendChild(noteEl);
      }

      const ctrl = document.createElement("div");
      ctrl.className = "node-ctrl";

      if (!node.isParent) {
        for (const st of STATUS_LIST) {
          const b = document.createElement("button");
          b.className = "st-btn st-" + st.key + (node.computedStatus === st.key ? " current" : "");
          b.textContent = st.label;
          b.onclick = async () => {
            state = await api("/api/set", { id: node.id, status: st.key });
            render();
            toast("Updated " + node.id + " -> " + st.key);
          };
          ctrl.appendChild(b);
        }

        const prioSel = document.createElement("select");
        prioSel.className = "prio-select";
        for (const opt of [
          { v: "none", l: "Priority" },
          { v: "P0", l: "P0" },
          { v: "P1", l: "P1" },
          { v: "P2", l: "P2" }
        ]) {
          const o = document.createElement("option");
          o.value = opt.v;
          o.textContent = opt.l;
          if ((node.priority || "none") === opt.v) o.selected = true;
          prioSel.appendChild(o);
        }
        prioSel.onchange = async () => {
          state = await api("/api/set", { id: node.id, status: node.computedStatus, priority: prioSel.value });
          render();
          toast("Updated priority for " + node.id);
        };
        ctrl.appendChild(prioSel);
      }

      const noteBtn = document.createElement("button");
      noteBtn.textContent = "Note";
      noteBtn.onclick = () => openDialog(
        "Edit Note: " + node.id,
        '<div class="field"><label>Note</label><input name="note" value="' + (node.note || "").replace(/"/g, "&quot;") + '" /></div>',
        async (fd) => {
          state = await api("/api/note", { id: node.id, note: fd.get("note") });
          render();
          toast("Saved note for " + node.id);
        }
      );
      ctrl.appendChild(noteBtn);

      const addBtn = document.createElement("button");
      addBtn.textContent = "+Child";
      addBtn.onclick = () => openDialog(
        "Add Child under " + node.id,
        '<div class="field"><label>Title</label><input name="title" required placeholder="Task title" /></div>' +
        '<div class="field"><label>Priority (optional)</label><select name="priority"><option value="">None</option><option value="P0">P0 Blocker</option><option value="P1">P1 Must-do</option><option value="P2">P2 Polish</option></select></div>' +
        '<div class="field"><label>Depends On (comma-separated IDs, optional)</label><input name="depends" placeholder="e.g. P1.1" /></div>' +
        '<div class="field"><label>Note (optional)</label><input name="note" placeholder="Scope + verification" /></div>',
        async (fd) => {
          state = await api("/api/add", {
            parent: node.id,
            title: fd.get("title"),
            priority: fd.get("priority"),
            depends: fd.get("depends"),
            note: fd.get("note")
          });
          render();
          toast("Added child task");
        }
      );
      ctrl.appendChild(addBtn);

      if (!node.isParent) {
        const splitBtn = document.createElement("button");
        splitBtn.textContent = "Split";
        splitBtn.onclick = () => openDialog(
          "Split " + node.id,
          '<div class="field"><label>Sub-task titles (one per line, min 2)</label><textarea name="lines" rows="4" required placeholder="Step 1&#10;Step 2"></textarea></div>',
          async (fd) => {
            const titles = String(fd.get("lines") || "").split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);
            state = await api("/api/split", { id: node.id, titles });
            render();
            toast("Split " + node.id);
          }
        );
        ctrl.appendChild(splitBtn);
      }

      row.appendChild(main);
      row.appendChild(ctrl);
      return row;
    }

    function appendSubtree(container, node, depth) {
      if (!matchesFilter(node)) return;
      container.appendChild(createNodeRow(node, depth));
      for (const child of node.children) appendSubtree(container, child, depth + 1);
    }

    function render() {
      if (!state) return;
      renderFilters();
      document.getElementById("projectTitle").textContent = state.project;
      const pct = state.projectTotal > 0 ? Math.round((state.projectDone / state.projectTotal) * 100) : 0;
      document.getElementById("summaryText").textContent =
        "Progress " + state.projectDone + "/" + state.projectTotal + " (" + pct + "%) · " + state.updatedAt;
      document.getElementById("progressBar").style.width = pct + "%";

      const list = document.getElementById("list");
      list.innerHTML = "";
      for (const root of state.roots) {
        if (!matchesFilter(root)) continue;
        const card = document.createElement("div");
        card.className = "stage";
        appendSubtree(card, root, 0);
        list.appendChild(card);
      }
    }

    document.getElementById("addRootBtn").onclick = () => openDialog(
      "Add Top-Level Stage",
      '<div class="field"><label>Stage Title</label><input name="title" required placeholder="e.g. P3 Release" /></div>' +
      '<div class="field"><label>Priority (optional)</label><select name="priority"><option value="">None</option><option value="P0">P0 Blocker</option><option value="P1">P1 Must-do</option><option value="P2">P2 Polish</option></select></div>' +
      '<div class="field"><label>Note (optional)</label><input name="note" /></div>',
      async (fd) => {
        state = await api("/api/add", { parent: "root", title: fd.get("title"), priority: fd.get("priority"), note: fd.get("note") });
        render();
        toast("Added stage");
      }
    );

    document.getElementById("rebuildBtn").onclick = async () => {
      state = await api("/api/build", {});
      render();
      toast("Rebuilt roadmap.markmap.md");
    };

    (async () => {
      try {
        state = await api("/api/tasks");
        render();
      } catch (err) {
        document.getElementById("summaryText").textContent = "Load failed: " + (err && err.message ? err.message : String(err));
      }
    })();
  </script>
</body>
</html>`;

function startUiServer(paths, port = 4173) {
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    try {
      if (req.method === "GET" && reqUrl.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(UI_HTML);
        return;
      }
      if (req.method === "GET" && reqUrl.pathname === "/api/tasks") {
        const data = loadData(paths);
        sendJson(res, 200, serializeTreeForApi(data, buildTree(data)));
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
        const tree = applySetStatus(paths, data, body.id, body.status, body.note, body.priority, body.depends);
        sendJson(res, 200, serializeTreeForApi(data, tree));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/note") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        sendJson(res, 200, serializeTreeForApi(data, applySetNote(paths, data, body.id, body.note)));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/add") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        const { tree } = applyAddTask(paths, data, body.parent, body.title, {
          id: body.id,
          status: body.status,
          priority: body.priority,
          depends: body.depends,
          note: body.note,
          fold: Boolean(body.fold)
        });
        sendJson(res, 200, serializeTreeForApi(data, tree));
        return;
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/split") {
        const body = await readJsonBody(req);
        const data = loadData(paths);
        const titles = Array.isArray(body.titles) ? body.titles : [];
        sendJson(res, 200, serializeTreeForApi(data, applySplitTask(paths, data, body.id, titles).tree));
        return;
      }
      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  server.listen(port, "127.0.0.1", () => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : port;
    console.log(`[slim-pm] Local console running at http://127.0.0.1:${actualPort}`);
    console.log("[slim-pm] Press Ctrl+C to stop.");
  });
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
  next [--json]
      Show unblocked doing/todo leaf tasks sorted by doing -> P0 > P1 > P2.
  list [todo|doing|done|blocked|dropped] [--priority P0|P1|P2]
      Print the full task tree.
  add <parentId|root> "<title>" [--priority P0|P1|P2] [--depends id1,id2] [--note "..."] [--fold]
      Add a child task with auto-incremented ID.
  set <id> <todo|doing|done|blocked|dropped> [--priority P0|P1|P2|none] [--depends a,b|none] [--note "..."]
      Update a leaf task and rebuild roadmap.markmap.md.
  split <id> "<title1>" "<title2>" [title3...]
      Convert a leaf task into numbered subtasks.
  build
      Validate tasks.json and regenerate roadmap.markmap.md.
  ui [--port 4173]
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
        resourceEntries.push({ name, fullPath, content: fs.readFileSync(fullPath, "utf8") });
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
      printTree(tree, filterStatus, normalizePriority(flags.priority));
      return;
    }

    if (cmd === "next") {
      const data = loadData(paths);
      const tree = buildTree(data);
      const ready = getReadyLeaves(tree);
      if (flags.json) {
        const format = (n) => ({
          id: n.id,
          title: n.title,
          status: n.computedStatus,
          priority: n.priority,
          dependsOn: n.dependsOn,
          note: n.note
        });
        console.log(JSON.stringify({
          progress: `${tree.projectDone}/${tree.projectTotal}`,
          readyCount: ready.length,
          next: ready[0] ? format(ready[0]) : null,
          ready: ready.map(format)
        }));
        return;
      }
      console.log(`Progress: ${tree.projectDone}/${tree.projectTotal} | Ready tasks: ${ready.length}`);
      ready.forEach((n, idx) => {
        const meta = STATUS_META[n.computedStatus] || STATUS_META.todo;
        const prio = n.priority ? ` [${n.priority}]` : "";
        const prefix = idx === 0 ? "-> " : "   ";
        console.log(`${prefix}${meta.icon} ${n.id}${prio} ${n.title}${n.note ? ` — ${n.note}` : ""}`);
      });
      return;
    }

    if (cmd === "set") {
      const [id, status] = positionals;
      if (!id || !status) {
        fail('Usage: pm.mjs set <id> <status> [--priority P0|P1|P2|none] [--depends a,b|none] [--note "..."]');
      }
      const data = loadData(paths);
      const tree = applySetStatus(paths, data, id, status, flags.note, flags.priority, flags.depends);
      console.log(`[slim-pm] Updated ${id} -> ${status}. Progress: ${tree.projectDone}/${tree.projectTotal}`);
      return;
    }

    if (cmd === "add") {
      const [parentArg, title] = positionals;
      if (!parentArg || !title) {
        fail('Usage: pm.mjs add <parentId|root> <title> [--id <id>] [--status <status>] [--priority P0|P1|P2] [--depends a,b] [--note "..."] [--fold]');
      }
      const data = loadData(paths);
      const { newTask, tree } = applyAddTask(paths, data, parentArg, title, flags);
      console.log(`[slim-pm] Added ${newTask.id} (${newTask.title}). Progress: ${tree.projectDone}/${tree.projectTotal}`);
      return;
    }

    if (cmd === "split") {
      const [id, ...subTitles] = positionals;
      if (!id || subTitles.length < 2) {
        fail("Usage: pm.mjs split <id> <title1> <title2> [title3...]");
      }
      const data = loadData(paths);
      const { created, tree } = applySplitTask(paths, data, id, subTitles);
      console.log(`[slim-pm] Split ${id} into ${created.map((c) => c.id).join(", ")}. Progress: ${tree.projectDone}/${tree.projectTotal}`);
      return;
    }

    if (cmd === "ui") {
      const port = flags.port !== undefined ? Number(flags.port) : 4173;
      if (!Number.isInteger(port) || port < 0 || port > 65535) fail(`Invalid port: ${flags.port}`);
      startUiServer(paths, port);
      return;
    }

    fail(`Unknown command "${cmd}". Available: install, init, next, build, list, set, add, split, ui`);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
