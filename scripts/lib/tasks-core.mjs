import fs from "node:fs";
import { VALID_STATUSES, VALID_PRIORITIES, PRIO_RANK, normalizeTags, doctorCheck } from "./util.mjs";

export const EXPECTED_VERSION = Symbol("expectedVersion");
export const TASKS_SCHEMA_VERSION = 1;

export function rejectFutureSchemaVersion(data) {
  if (typeof data?.version === "number" && data.version > TASKS_SCHEMA_VERSION) {
    throw new Error(`Unsupported tasks.json schema version ${data.version}. Upgrade slim-pm before using this file.`);
  }
}

export function checkExpectedVersion(data, expected) {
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

export function loadData(paths) {
  if (!fs.existsSync(paths.tasksPath)) {
    throw new Error(`Missing tasks file: ${paths.tasksPath} (run "init" first)`);
  }
  const raw = fs.readFileSync(paths.tasksPath, "utf8");
  const data = JSON.parse(raw);
  validateData(data);
  return data;
}

export function inspectTasks(paths) {
  try {
    const data = loadData(paths);
    return { data, check: doctorCheck("tasks-valid", "pass", "tasks.json exists and passes validation.") };
  } catch (err) {
    return { data: null, check: doctorCheck("tasks-valid", "error", err.message) };
  }
}

export function validateData(data) {
  rejectFutureSchemaVersion(data);
  if (!data || typeof data !== "object" || !Array.isArray(data.tasks)) {
    throw new Error("Invalid tasks.json format: expected { tasks: [] }.");
  }
  if (data.version !== undefined && data.version !== TASKS_SCHEMA_VERSION) {
    throw new Error(`Invalid tasks.json schema version: expected ${TASKS_SCHEMA_VERSION}.`);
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

export function buildTree(data) {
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

export function getReadyLeaves(tree) {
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

export function formatReadyTask(node) {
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

export function serializeNextPayload(tree) {
  const ready = getReadyLeaves(tree);
  return {
    progress: `${tree.projectDone}/${tree.projectTotal}`,
    readyCount: ready.length,
    next: ready[0] ? formatReadyTask(ready[0]) : null,
    ready: ready.map(formatReadyTask)
  };
}

export function nextChildId(data, parentId) {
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

export function insertAfterSubtree(tasks, parentId, newTask) {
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
