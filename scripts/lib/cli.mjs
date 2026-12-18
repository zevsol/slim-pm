import fs from "node:fs";
import path from "node:path";
import { VALID_STATUSES, STATUS_META, fail, normalizePriority, parseFlags } from "./util.mjs";
import { UNKNOWN_VERSION, getPackageVersion, resolvePaths } from "./fs-paths.mjs";
import { checkExpectedVersion, loadData, buildTree, getReadyLeaves, serializeNextPayload } from "./tasks-core.mjs";
import { initProject, buildMarkmap, applySetStatus, applyAddTask, applyEditTask, applyRemoveTask, applySplitTask } from "./tasks-ops.mjs";
import { detectImportFormat, parseMarkdownImport, parseJsonImport, applyImportTasks } from "./import.mjs";
import { runDoctor, printDoctorReport } from "./doctor.mjs";
import { installSkill } from "./install.mjs";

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

function printHelp() {
  const version = getPackageVersion();
  const versionLabel = version && version !== UNKNOWN_VERSION ? ` v${version}` : " (version unknown)";
  console.log(`slim-pm${versionLabel} — Zero-dependency PM + Doc Guard for AI Coding Agents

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

export async function main() {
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
      if (res.dryRun) {
        for (const p of res.created) console.log(`${tag}   + create: ${p}`);
        for (const p of res.updated) console.log(`${tag}   ~ update: ${p}`);
        for (const p of res.skipped) console.log(`${tag}   = skip: ${p}`);
      }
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
      const tree = buildMarkmap(paths, data);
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
      const { startUiServer } = await import("./server.mjs");
      startUiServer(paths, port, !hasExplicitPort, lang);
      return;
    }

    fail(`Unknown command "${cmd}". Available: install, init, doctor, next, build, list, set, add, import, edit, remove, split, ui`);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}
