import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const checkFile = fileURLToPath(import.meta.url);
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const shellModules = new Set(["shell.js", "sidebar.js", "filters.js", "metrics.js"]);
const appModules = new Set(["app.js", "actions.js", "task-actions.js"]);
const dynamicImport = /\bimport(?:\s|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/|\/\/[^\r\n\u2028\u2029]*)*\(/u;

function layer(moduleId) {
  const directory = moduleId.split("/")[0];
  if (directory === "base") return 0;
  if (directory === "model") return 1;
  if (directory === "shared") return 2;
  if (["views", "drawer", "modals", "commands"].includes(directory) || shellModules.has(moduleId)) return 3;
  if (["drawer.js", "modals.js", "command-center.js"].includes(moduleId)) return 3;
  if (appModules.has(moduleId)) return 4;
  return -1;
}

function allowsImport(from, to) {
  const fromLayer = layer(from);
  const toLayer = layer(to);
  if (toLayer < fromLayer) return true;
  if (toLayer > fromLayer) return false;
  if (from === "base/i18n.js") return /^base\/messages-[\w-]+\.js$/.test(to);
  if (fromLayer === 2) return to === "shared/dom.js";
  if (from === "views/stages.js") return ["views/stage-card.js", "views/markmap.js"].includes(to);
  if (from === "drawer.js" || from === "modals.js") return to.startsWith(from.replace(".js", "/"));
  if (from === "modals/task-forms.js") return to === "modals/task-pickers.js";
  if (from === "command-center.js") return to.startsWith("commands/");
  return from === "app.js" && appModules.has(to);
}

function collectModules(root, directory = "") {
  const modules = [];
  const entries = readdirSync(path.join(root, directory), { withFileTypes: true });
  for (const entry of entries) {
    const moduleId = directory ? `${directory}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Unexpected symlink in UI modules: ${moduleId}`);
    if (entry.isDirectory()) modules.push(...collectModules(root, moduleId));
    else if (entry.isFile() && entry.name.endsWith(".js")) modules.push(moduleId);
  }
  return modules.sort();
}

function reportCycles(graph, errors) {
  const active = new Set();
  const visited = new Set();

  function visit(moduleId) {
    if (active.has(moduleId)) {
      const stack = [...active];
      errors.push(`UI import cycle: ${[...stack.slice(stack.indexOf(moduleId)), moduleId].join(" -> ")}`);
      return;
    }
    if (visited.has(moduleId)) return;
    active.add(moduleId);
    for (const target of graph.get(moduleId)) visit(target);
    active.delete(moduleId);
    visited.add(moduleId);
  }

  for (const moduleId of graph.keys()) visit(moduleId);
}

export function checkUiModules(root) {
  const errors = [];
  const warnings = [];
  if (!existsSync(root)) return { errors, warnings };
  if (lstatSync(root).isSymbolicLink()) throw new Error(`Unexpected symlink for the UI module root: ${root}`);
  const graph = new Map(collectModules(root).map((moduleId) => [moduleId, []]));

  for (const [moduleId, dependencies] of graph) {
    const source = readFileSync(path.join(root, moduleId), "utf8");
    const lineCount = source ? source.replace(/\n$/, "").split("\n").length : 0;
    if (lineCount > 600) errors.push(`${moduleId}: ${lineCount} lines exceeds the 600-line limit`);
    else if (lineCount > 400) warnings.push(`${moduleId}: ${lineCount} lines exceeds the 400-line guideline`);
    if (layer(moduleId) < 0) errors.push(`${moduleId}: missing UI module layer`);
    if (dynamicImport.test(source)) errors.push(`${moduleId}: dynamic import() is forbidden`);

    let parsed;
    try {
      parsed = new vm.SourceTextModule(source, { identifier: moduleId });
    } catch (err) {
      errors.push(`${moduleId}: ${err.message}`);
      continue;
    }
    for (const specifier of parsed.dependencySpecifiers) {
      if (!/^(?:\.\.?\/)(?:[\w.-]+\/)*[\w.-]+\.js$/.test(specifier)) {
        errors.push(`${moduleId}: use a relative .js import for ${JSON.stringify(specifier)}`);
        continue;
      }
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(moduleId), specifier));
      if (!graph.has(target)) {
        errors.push(`${moduleId}: import must resolve inside the UI module tree: ${specifier}`);
        continue;
      }
      dependencies.push(target);
      if (!allowsImport(moduleId, target)) errors.push(`${moduleId}: disallowed layer dependency on ${target}`);
    }
  }
  reportCycles(graph, errors);
  return { errors, warnings };
}

function runNode(args) {
  const result = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function main() {
  if (!vm.SourceTextModule) {
    runNode(["--experimental-vm-modules", "--no-warnings", checkFile]);
    return;
  }

  const scriptsDir = path.join(projectRoot, "scripts");
  const libDir = path.join(scriptsDir, "lib");
  const modules = readdirSync(libDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs"))
    .map((entry) => entry.name)
    .sort();
  runNode(["--check", path.join(scriptsDir, "pm.mjs")]);
  for (const moduleName of modules) runNode(["--check", path.join(libDir, moduleName)]);

  const frontend = path.join(projectRoot, "resources", "ui", "js");
  if (!existsSync(path.join(frontend, "app.js"))) {
    console.error("Missing UI module entry: resources/ui/js/app.js");
    process.exitCode = 1;
    return;
  }
  const { errors, warnings } = checkUiModules(frontend);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === checkFile) main();
