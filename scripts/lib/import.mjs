import path from "node:path";
import { VALID_STATUSES, normalizeDoc } from "./util.mjs";
import { validateData } from "./tasks-core.mjs";
import { saveAndBuild, appendTask } from "./tasks-ops.mjs";

export function detectImportFormat(source, raw, formatFlag) {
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

export function parseMarkdownImport(raw) {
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

export function parseJsonImport(raw) {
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

export function applyImportTasks(paths, data, parentArg, roots, opts = {}) {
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
