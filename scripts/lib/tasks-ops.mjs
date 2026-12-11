import fs from "node:fs";
import path from "node:path";
import { VALID_STATUSES, nowLocalIso, normalizeAssignee, todayDate, normalizePriority, normalizeDepends, normalizeTags, normalizeDoc } from "./util.mjs";
import { RESOURCES_DIR, writeFileAtomic } from "./fs-paths.mjs";
import { EXPECTED_VERSION, TASKS_SCHEMA_VERSION, rejectFutureSchemaVersion, loadData, validateData, buildTree, nextChildId, insertAfterSubtree } from "./tasks-core.mjs";
import { renderMarkmap } from "./markmap.mjs";

function loadTemplate(name, fallback) {
  const tplPath = path.join(RESOURCES_DIR, name);
  if (fs.existsSync(tplPath)) {
    return fs.readFileSync(tplPath, "utf8");
  }
  return fallback;
}

function readExistingTasksForInit(paths, force) {
  if (!fs.existsSync(paths.tasksPath)) return null;
  if (!force) return loadData(paths);

  const raw = fs.readFileSync(paths.tasksPath, "utf8");
  let data;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return null;
  }
  rejectFutureSchemaVersion(data);
  return data;
}

export function initProject(paths, flags) {
  const projectName = String(flags.project || path.basename(paths.rootDir) || "My Project").trim();
  const force = Boolean(flags.force);
  const existingTasks = readExistingTasksForInit(paths, force);
  const date = todayDate();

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
        version: TASKS_SCHEMA_VERSION,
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

  const vars = { PROJECT: projectName, DATE: date };
  const renderMarkdown = (text) => text.replace(/\{\{(PROJECT|DATE)\}\}/g, (_, key) => vars[key]);
  const keepTasks = !force && existingTasks !== null;
  const data = keepTasks ? existingTasks : {
    ...JSON.parse(tasksTpl),
    project: projectName,
    updatedAt: nowLocalIso(existingTasks?.updatedAt)
  };
  if (!keepTasks) validateData(data);
  const tree = buildTree(data);
  const markmapMd = renderMarkmap(data);

  const created = [];
  const skipped = [];
  fs.mkdirSync(paths.notesDir, { recursive: true });

  for (const [target, raw] of [
    [paths.overviewPath, renderMarkdown(overviewTpl)],
    [paths.decisionsPath, renderMarkdown(decisionsTpl)]
  ]) {
    if (fs.existsSync(target) && !force) {
      skipped.push(path.relative(paths.rootDir, target));
    } else {
      writeFileAtomic(target, raw);
      created.push(path.relative(paths.rootDir, target));
    }
  }

  const relativeTasksPath = path.relative(paths.rootDir, paths.tasksPath);
  if (keepTasks) {
    skipped.push(relativeTasksPath);
  } else {
    writeFileAtomic(paths.tasksPath, JSON.stringify(data, null, 2) + "\n");
    created.push(relativeTasksPath);
  }

  writeMarkmapIfChanged(paths.markmapPath, markmapMd);
  return { created, skipped, tree };
}

function writeMarkmapIfChanged(markmapPath, markmapMd) {
  if (!fs.existsSync(markmapPath) || fs.readFileSync(markmapPath, "utf8") !== markmapMd) {
    writeFileAtomic(markmapPath, markmapMd);
  }
}

export function buildMarkmap(paths, data) {
  validateData(data);
  const tree = buildTree(data);
  const markmapMd = renderMarkmap(data);
  writeMarkmapIfChanged(paths.markmapPath, markmapMd);
  return tree;
}

export function saveAndBuild(paths, data) {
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

export function applySetStatus(paths, data, id, status, note, priority, dependsRaw, assigneeRaw) {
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

export function applySetNote(paths, data, id, note) {
  const target = data.tasks.find((t) => t.id === id);
  if (!target) throw new Error(`Task not found: ${id}`);
  target.note = typeof note === "string" ? note.trim() : "";
  return saveAndBuild(paths, data);
}

export function appendTask(data, parentArg, title, opts = {}) {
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

export function applyAddTask(paths, data, parentArg, title, opts = {}) {
  const newTask = appendTask(data, parentArg, title, opts);
  const tree = saveAndBuild(paths, data);
  return { newTask, tree };
}

export function applyEditTask(paths, data, id, opts = {}) {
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

export function applyRemoveTask(paths, data, id, opts = {}) {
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

export function applySplitTask(paths, data, id, subTitles) {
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
