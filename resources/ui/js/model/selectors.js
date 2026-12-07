import { PRIORITY_RANK, TASK_VIEWS } from "../base/constants.js";

export function flattenNodes(roots) {
  const list = [];
  function walk(node, depth, rootTitle) {
    list.push({ node, depth, rootTitle });
    for (const child of node.children) walk(child, depth + 1, rootTitle);
  }
  for (const root of roots) walk(root, 0, root.title);
  return list;
}

export function findNodeById(tasks, id) {
  if (!tasks || !id) return null;
  return flattenNodes(tasks.roots).find(({ node }) => node.id === id)?.node ?? null;
}

export function findRootContaining(tasks, taskId) {
  const contains = (node) => node.id === taskId || node.children.some(contains);
  return tasks?.roots.find(contains);
}

export function showsTaskFilters({ view, stageMode }) {
  return TASK_VIEWS.includes(view) && !(view === "stages" && stageMode === "markmap");
}

export function hasActiveFilters(view, { hideDone, filterStatus, filterPriority, filterTag, searchQuery }) {
  return Boolean((hideDone && view !== "focus") || filterStatus !== "all" || filterPriority !== "all" || filterTag || searchQuery);
}

export function matchesSelf(node, { hideDone, filterStatus, filterPriority, filterTag, searchQuery }) {
  if (hideDone && (node.computedStatus === "done" || node.computedStatus === "dropped")) return false;
  if (filterStatus === "ready") {
    if (node.isParent || !node.isReady) return false;
  } else if (filterStatus !== "all" && node.computedStatus !== filterStatus) {
    return false;
  }
  if (filterPriority !== "all" && node.priority !== filterPriority) return false;
  if (filterTag && !(node.tags || []).some((tag) => tag.toLowerCase() === filterTag.toLowerCase())) return false;
  if (searchQuery) {
    const haystack = [node.id, node.title, node.note, node.doc, node.assignee, ...(node.tags || [])].join(" ").toLowerCase();
    if (!haystack.includes(searchQuery.toLowerCase())) return false;
  }
  return true;
}

export function matchesTree(node, filters) {
  return matchesSelf(node, filters) || node.children.some((child) => matchesTree(child, filters));
}

export function getActiveStage(tasks) {
  if (!tasks?.roots.length) return null;
  return tasks.roots.find((root) => root.computedStatus === "doing") ||
    tasks.roots.find((root) => root.computedStatus !== "done" && root.computedStatus !== "dropped") ||
    tasks.roots.at(-1);
}

export function getSidebarTagView(view) {
  return TASK_VIEWS.includes(view) ? view : "stages";
}

export function toggleTagFilter(currentTag, tag) {
  return currentTag.toLowerCase() === tag.toLowerCase() ? "" : tag;
}

export function getFocusCount(nodes) {
  return nodes.filter(({ node }) => !node.isParent && (
    node.computedStatus === "doing" ||
    (node.computedStatus === "todo" && node.isReady) ||
    node.computedStatus === "review"
  )).length;
}

export function getTagCounts(nodes) {
  const counts = new Map();
  for (const { node } of nodes) {
    for (const tag of node.tags || []) {
      const key = tag.toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return counts;
}

export function selectMetrics(tasks) {
  const leaves = flattenNodes(tasks.roots).filter(({ node }) => !node.isParent).map(({ node }) => node);
  const statusRank = { doing: 0, todo: 1 };
  const nextTask = leaves
    .filter((node) => node.isReady && (node.computedStatus === "doing" || node.computedStatus === "todo"))
    .sort((a, b) => statusRank[a.computedStatus] - statusRank[b.computedStatus] ||
      (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3))[0] || null;
  const blockedTask = leaves.find((node) => node.computedStatus === "blocked") || null;
  return { nextTask, blockedTask };
}
