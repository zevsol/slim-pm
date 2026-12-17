import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT, filesUnder } from "./helpers.mjs";
import { CLI_PREFIX_OPTIONS, DEFAULT_CLI_PREFIX, formatCliCommand, normalizeCliPrefix } from "../resources/ui/js/base/cli-text.js";
import { createTranslator } from "../resources/ui/js/base/i18n.js";
import { commandCenterTemplate } from "../resources/ui/js/commands/template.js";
import { createQueryCommands } from "../resources/ui/js/commands/query-commands.js";
import { createSetupCommands } from "../resources/ui/js/commands/setup-commands.js";
import { createTaskCommands } from "../resources/ui/js/commands/task-commands.js";
import { drawerTemplate } from "../resources/ui/js/drawer/template.js";
import { renderMetrics } from "../resources/ui/js/metrics.js";
import { createWorkspace, DEFAULT_FILTERS } from "../resources/ui/js/model/workspace.js";
import { createTaskForms } from "../resources/ui/js/modals/task-forms.js";
import { createTaskRowRenderer } from "../resources/ui/js/shared/task-row.js";
import { createShell } from "../resources/ui/js/shell.js";
import { createSidebar } from "../resources/ui/js/sidebar.js";
import { renderByTag } from "../resources/ui/js/views/by-tag.js";
import { createDecisionsView } from "../resources/ui/js/views/decisions.js";
import { renderDocs } from "../resources/ui/js/views/docs.js";
import { createFocusView } from "../resources/ui/js/views/focus.js";
import { createStageCard } from "../resources/ui/js/views/stage-card.js";

const resources = path.join(REPO_ROOT, "resources");
const uiDir = path.join(resources, "ui");
const shellPath = path.join(resources, "ui.html");
const readStyle = (name) => fs.readFileSync(path.join(uiDir, "styles", name), "utf8");
const t = createTranslator(() => "en");
const noop = () => {};

class Element extends EventTarget {
  children = [];
  attributes = {};
  dataset = {};
  style = {};
  className = "";
  hidden = false;
  value = "";
  text = "";
  classList = { remove: noop, toggle: noop, contains: () => false };

  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(""); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key]; }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  appendChild(child) { this.children.push(child); return child; }

  findAll(match) {
    return this.children.flatMap((child) => [
      ...(match(child) ? [child] : []), ...(child.findAll ? child.findAll(match) : [])
    ]);
  }
  querySelector(selector) {
    assert.ok(selector.startsWith("."), "Fixture only resolves class selectors");
    return this.findAll((child) => child.className?.split(" ").includes(selector.slice(1)))[0] ?? null;
  }
}

function makeDocument() {
  const nodes = new Map();
  function element(key) {
    if (!nodes.has(key)) nodes.set(key, new Element());
    return nodes.get(key);
  }
  return {
    getElementById: element,
    querySelector: element,
    createElement: () => new Element(),
    createTextNode: (textContent) => ({ textContent })
  };
}

function task(overrides) {
  return {
    id: "P1.1", title: "Title", children: [], computedStatus: "todo", isReady: true, isParent: false,
    priority: "P1", tags: ["frontend"], dependsOn: [], doneCount: 0, totalCount: 1,
    ...overrides
  };
}

test("UI shell has one native module entry and loads the local styles in cascade order", () => {
  const html = fs.readFileSync(shellPath, "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)].map((match) => match[0]);
  assert.deepEqual(scripts, ['<script type="module" src="/assets/ui/js/app.js"></script>']);
  assert.match(html, /data-default-lang="auto" data-csrf=""/);
  assert.doesNotMatch(html, /<style\b|<dialog\b|id="inspectorDrawer"/i);

  const styleLinks = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(styleLinks.slice(0, 3), ["tokens", "layout", "components"].map((name) => "/assets/ui/styles/" + name + ".css"));
  assert.deepEqual([...styleLinks].sort(), fs.readdirSync(path.join(uiDir, "styles")).sort().map((name) => "/assets/ui/styles/" + name));
  assert.match(readStyle("layout.css"), /html\s*\{[^}]*scrollbar-gutter:\s*stable/);
  assert.match(readStyle("layout.css"), /@media \(max-width: 1399\.98px\)\s*\{\s*body\.drawer-open \.canvas \{ padding-right: 26px; \}/);
  assert.match(readStyle("components.css"), /body\.drawer-open \.toast \{ right: 440px; \}/);
  assert.match(readStyle("components.css"), /top: 120px; bottom: auto; left: 50%; right: auto;/);
  assert.match(readStyle("tokens.css"), /\[data-theme="dark"\]\s*\{[^}]*--text-faint: #8296af/);
  assert.match(readStyle("dialogs.css"), /dialog\.wide\s*\{\s*width:\s*min\(760px, 94vw\)/);
  assert.match(readStyle("layout.css"), /body\.modal-open\s*\{\s*overflow:\s*hidden/);
});

test("all UI sources stay LF and avoid external assets, CDN references and native browser dialogs", () => {
  for (const file of [shellPath, ...filesUnder(uiDir)]) {
    if (!/\.(html|css|js)$/.test(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    const relative = path.relative(REPO_ROOT, file);
    assert.doesNotMatch(text, /\r/, relative);
    assert.doesNotMatch(text, /https?:\/\/|\bcdn\b|@import\b|(?:src|href)\s*=\s*["']\/\/|url\(\s*["']?\/\//i, relative);
    assert.doesNotMatch(text, /\b(?:alert|confirm|prompt)\s*\(|\b(?:window|globalThis)\s*\[\s*["'](?:alert|confirm|prompt)["']\s*\]/, relative);
  }
});

test("toolbar actions follow the active view and disable filters for Markmap and document views", () => {
  const document = makeDocument();
  const workspace = createWorkspace();
  const calls = [];
  const shell = createShell({ document, t, isSidebarVisible: () => true, renderFilterPills: (visible) => calls.push(visible) });
  const display = (id) => document.getElementById(id).style.display;
  for (const [view, mode, addStage, addTask, addDecision, filters, hideDone] of [
    ["stages", "all", "", "none", "none", "", ""],
    ["stages", "markmap", "", "none", "none", "none", "none"],
    ["focus", "all", "none", "", "none", "", "none"],
    ["by-tag", "all", "none", "", "none", "", ""],
    ["decisions", "all", "none", "none", "", "none", "none"],
    ["docs", "all", "none", "none", "none", "none", "none"]
  ]) {
    workspace.setView(view);
    workspace.setStageMode(mode);
    shell.renderChrome(workspace.snapshot());
    assert.deepEqual(
      ["addStageBtn", "addTaskBtn", "addDecisionBtn", "filterTrigger", "hideDoneBtn"].map(display),
      [addStage, addTask, addDecision, filters, hideDone], view + "/" + mode
    );
    assert.equal(calls.at(-1), filters === "");
  }
});

test("task, stage, sidebar and metrics output preserve untrusted text and explicit task actions", () => {
  const document = makeDocument();
  const hostile = '<em data-x="unsafe">literal</em>';
  const node = task({ title: hostile, doc: hostile, tags: [hostile], note: hostile });
  const blocked = task({ id: "P1.2", title: hostile, computedStatus: "blocked", isReady: false });
  const root = task({ id: "P1", title: hostile, children: [node, blocked], isParent: true });
  const opened = [];
  const statuses = [];
  const docRefs = [];
  const row = createTaskRowRenderer({
    document, t, getSelection: () => ({ activeTaskId: node.id, highlightTaskId: node.id }),
    openTask: (id) => opened.push(id), addChild: noop, setStatus: (...args) => statuses.push(args),
    openDocument: (...args) => docRefs.push(args), toggleStatusMenu: noop, toggleTag: noop
  });
  const rendered = row(node, 0);
  assert.match(rendered.className, /is-selected/);
  assert.match(rendered.className, /new-highlight/);
  assert.equal(rendered.querySelector(".row-title").textContent, hostile);
  assert.match(rendered.querySelector(".doc-chip").innerHTML, /&lt;em data-x=&quot;unsafe&quot;&gt;/);
  assert.doesNotMatch(rendered.querySelector(".doc-chip").innerHTML, /<em\b/);
  rendered.querySelector(".circle-btn").onclick({ stopPropagation: noop });
  rendered.querySelector(".doc-chip").onclick({ stopPropagation: noop });
  assert.deepEqual(statuses, [[node, "done"]]);
  assert.deepEqual(docRefs, [[hostile, node.id]]);

  const element = createStageCard(root, {
    document, t, collapsed: false, compact: false, matchesChild: () => true, createTaskRow: row,
    toggleStage: noop, openTask: (id) => opened.push(id), addChild: noop
  });
  assert.equal(element.querySelector(".stage-title").textContent, hostile);
  element.querySelector(".stage-head-right").children[0].onclick({ stopPropagation: noop });
  assert.deepEqual(opened, [root.id]);

  const tasks = { roots: [root], allTags: [hostile], projectDone: 0, projectTotal: 2 };
  const sidebar = createSidebar({ document, t, isNarrow: () => false, navigateToView: noop, selectTag: noop });
  sidebar.render(tasks, { view: "stages", filters: DEFAULT_FILTERS });
  const tagButton = document.getElementById("sideTags").children[1];
  assert.match(tagButton.innerHTML, /&lt;em data-x=&quot;unsafe&quot;&gt;/);
  assert.doesNotMatch(tagButton.innerHTML, /<em\b/);
  renderMetrics(tasks, "stages", { document, t, openTask: noop });
  const metrics = document.getElementById("metricsGrid").innerHTML;
  assert.equal((metrics.match(/&lt;em data-x=&quot;unsafe&quot;&gt;/g) || []).length, 2);
  assert.doesNotMatch(metrics, /<em\b/);
});

test("Focus review selection yields a review package, and By Tag retains review progress", async () => {
  const document = makeDocument();
  const taskData = {
    roots: [task({ id: "P1", isParent: true, children: [
      task({ id: "P1.1", title: "Ready" }),
      task({ id: "P1.2", title: "Review this", computedStatus: "review", isReady: false })
    ] })]
  };
  const lines = [];
  const starts = [];
  const createRow = createTaskRowRenderer({
    document, t, getSelection: () => ({}), openTask: noop, addChild: noop,
    setStatus: noop, openDocument: noop, toggleStatusMenu: noop, toggleTag: noop
  });
  const focus = createFocusView({
    document, t, createTaskRow: createRow, copyText: async (text) => lines.push(text),
    renderMain: noop, startTask: (id) => starts.push(id)
  });
  const context = { filters: DEFAULT_FILTERS };
  const container = new Element();
  focus(container, taskData, context);
  container.querySelector(".focus-start-btn").onclick({ stopPropagation: noop });
  assert.deepEqual(starts, ["P1.1"]);
  const choice = container.querySelector(".focus-review-select");
  assert.match(choice.getAttribute("aria-label"), /P1\.2/);
  choice.checked = true;
  choice.onchange();
  container.replaceChildren();
  focus(container, taskData, context);
  const copy = container.findAll((node) => node.textContent === t("reviewCopyPackage")).at(-1);
  assert.equal(copy.disabled, false);
  await copy.onclick();
  const [instructions, json] = lines[0].split("\n\n");
  assert.match(instructions, /CHANGES_REQUESTED/);
  assert.deepEqual(JSON.parse(json).map(({ id }) => id), ["P1.2"]);

  container.replaceChildren();
  renderByTag(container, taskData, context, { document, t, createTaskRow: createRow });
  const progress = container.querySelector(".tag-progress");
  assert.match(progress.getAttribute("aria-label"), /Review 1/);
});

test("readers preserve linked-task navigation and tabs for missing documents", () => {
  const document = makeDocument();
  const record = {
    id: "DEC-001", date: "2026-12-07", title: "<strong>Title</strong>", linkedTasks: ["P1.1"],
    approvedBy: "<em>Approver</em>", decision: "Body", reason: "Reason"
  };
  const open = [];
  const container = new Element();
  const decisions = createDecisionsView({
    document, t, openTask: (...args) => open.push(args), openDocument: noop, copyText: noop, renderMain: noop
  });
  decisions.highlight("dec-001");
  decisions.render(container, { docs: { decisions: [record] }, tasks: { roots: [task({})] } });
  assert.equal(container.querySelector(".decision-reader-title").textContent, record.title);
  assert.match(container.querySelector(".dec-side-card").innerHTML, /&lt;em&gt;Approver&lt;\/em&gt;/);
  assert.match(container.querySelector(".decision-reader").className, /highlight/);
  container.querySelector(".dec-task-link").onclick();
  assert.deepEqual(open, [["P1.1", "decisions"]]);

  container.replaceChildren();
  renderDocs(container, {
    docs: { files: [{ name: "overview.md", path: "docs/project/overview.md" }] },
    docPath: "missing.md", activeDoc: { path: "missing.md", missing: true }
  }, { document, t, openDocument: noop });
  assert.equal(container.querySelector(".doc-tabs").children[0].children[0].textContent, "overview.md");
  assert.match(container.querySelector(".doc-content").textContent, /missing\.md/);
});

test("new-task form uses labeled fields, a real destination, dependencies and the active By Tag value", async () => {
  const root = task({ id: "P1", isParent: true, children: [task({ parent: "P1" })] });
  const selected = new Element();
  selected.dataset.tag = "frontend";
  const parentSelect = new Element();
  const depends = new Element();
  const form = {
    querySelector: (selector) => selector.startsWith("select") ? parentSelect : depends,
    querySelectorAll: () => [selected]
  };
  const writes = [];
  let markup;
  let submit;
  const forms = createTaskForms({
    document: { getElementById: () => form },
    t, getProject: () => ({ tasks: { roots: [root] }, docs: {} }),
    getWorkspace: () => ({ view: "by-tag", filters: { filterTag: "frontend" } }),
    openForm: (_title, html, onSubmit) => { markup = html; submit = onSubmit; },
    writeActions: { addFromForm: (...args) => writes.push(args) }
  });
  forms.openTask();
  for (const field of ["newTaskParent", "newTaskTitle", "newTaskPriority", "modalLinkedDoc", "newTaskNote"]) {
    assert.ok(markup.includes('for="' + field + '"'));
    assert.ok(markup.includes('id="' + field + '"'));
  }
  assert.match(markup, /name="parent" required/);
  assert.match(markup, /<option value="root">/);
  assert.equal(depends.hidden, true);
  assert.equal(selected.getAttribute("aria-pressed"), "true");
  parentSelect.value = "P1";
  parentSelect.dispatchEvent(new Event("change"));
  assert.equal(depends.hidden, false);
  assert.match(depends.innerHTML, /name="depends" value="P1\.1"/);
  for (const priority of ["P0", "P1", "P2"]) assert.ok(markup.includes('value="' + priority + '"'));
  const data = new FormData();
  data.set("parent", "P1");
  data.set("title", "New Task");
  data.append("depends", "P1.1");
  await submit(data, form);
  assert.equal(writes[0][0].parent, "P1");
  assert.deepEqual(writes[0][0].tags, ["frontend"]);
  assert.deepEqual(writes[0][0].depends, ["P1.1"]);
});

test("mounted component templates preserve command tabs, the assignee field and drawer guard controls", () => {
  const tabs = [...commandCenterTemplate.matchAll(/data-cc-tab="([^"]+)" role="tab"/g)].map((match) => match[1]);
  assert.deepEqual(tabs, ["add", "set", "edit", "split", "remove", "next", "list", "install", "build", "init", "ui"]);
  assert.match(commandCenterTemplate, /id="ccSearchInput"[^>]*type="search"/);
  assert.match(commandCenterTemplate, /id="ccCliPrefix"/);
  assert.match(commandCenterTemplate, /id="ccPrefixHint"/);
  assert.match(drawerTemplate, /for="dAssignee"/);
  assert.match(drawerTemplate, /id="dAssignee"[^>]*placeholder="@zevsol \/ Codex"/);
  assert.match(drawerTemplate, /id="dTitle"[^>]*required/);
  assert.match(drawerTemplate, /id="unsavedBar"/);
});

test("review-first guidance agrees across the runnable Next command, AGENTS and Skill", async () => {
  const agents = fs.readFileSync(path.join(REPO_ROOT, "AGENTS.md"), "utf8");
  const skill = fs.readFileSync(path.join(REPO_ROOT, "SKILL.md"), "utf8");
  assert.ok(agents.includes("set <id> review"));
  assert.match(agents, /Never mark a task .done. unilaterally/);
  assert.ok(skill.includes("todo -> doing -> review -> done"));
  assert.ok(skill.includes("slim-pm set <id> review"));
  for (const [lang, expected] of [
    ["en", /set the task status to review for human review/],
    ["zh", /设为 review 等待人工审查/]
  ]) {
    const document = makeDocument();
    const query = createQueryCommands({
      document, t: createTranslator(() => lang), getLanguage: () => lang,
      request: async (url) => {
        assert.equal(url, "/api/next");
        return { progress: "0/1", next: { id: "P1.1", status: "todo", title: "Task" } };
      },
      setCommandCenterError: (message) => assert.equal(message, "")
    });
    query.mount();
    await document.getElementById("ccNextGenerate").onclick();
    assert.match(document.getElementById("ccNextPrompt").value, expected);
    assert.equal(document.getElementById("ccNextCopy").disabled, false);
  }
});

test("Command Center CLI previews follow the Route X tiered runner prefix", () => {
  assert.deepEqual(
    CLI_PREFIX_OPTIONS.map((opt) => opt.value),
    ["./node_modules/.bin/slim-pm", "slim-pm", "npx slim-pm"]
  );
  assert.equal(DEFAULT_CLI_PREFIX, "slim-pm");
  assert.equal(normalizeCliPrefix("./node_modules/.bin/slim-pm"), "./node_modules/.bin/slim-pm");
  assert.equal(normalizeCliPrefix("npx slim-pm"), "npx slim-pm");
  assert.equal(normalizeCliPrefix("untrusted-cmd"), DEFAULT_CLI_PREFIX);
  assert.equal(formatCliCommand("./node_modules/.bin/slim-pm", "next", "--json"), "./node_modules/.bin/slim-pm next --json");

  let prefix = "./node_modules/.bin/slim-pm";
  const document = makeDocument();
  document.querySelectorAll = (selector) => {
    if (selector.endsWith(":checked")) return [{ value: "agents" }];
    return [];
  };
  document.getElementById("ccListStatus").value = "all";
  document.getElementById("ccListPriority").value = "all";
  document.getElementById("ccAddParent").value = "P1";
  document.getElementById("ccAddTitle").value = "Add tests";
  document.getElementById("ccSetTask").value = "P1.1";
  document.getElementById("ccSetStatus").value = "review";
  document.getElementById("ccEditTask").value = "P1.1";
  document.getElementById("ccSplitTask").value = "P1.1";
  document.getElementById("ccRemoveTask").value = "P1.1";

  const query = createQueryCommands({ document, t, getCliPrefix: () => prefix, getTasks: () => ({ roots: [], allTags: [] }) });
  const setup = createSetupCommands({ document, t, getCliPrefix: () => prefix, getProject: () => ({}) });
  const tasks = createTaskCommands({ document, t, getCliPrefix: () => prefix, getTasks: () => ({ roots: [] }) });

  query.updatePreview();
  setup.updatePreview();
  tasks.updatePreview();
  assert.equal(document.getElementById("ccNextCmd").textContent, "./node_modules/.bin/slim-pm next --json");
  assert.equal(document.getElementById("ccBuildCmd").textContent, "./node_modules/.bin/slim-pm build");
  assert.equal(document.getElementById("ccInstallCmd").textContent, "./node_modules/.bin/slim-pm install --target agents");
  assert.equal(document.getElementById("ccSetCmd").textContent, "./node_modules/.bin/slim-pm set P1.1 review");

  prefix = "npx slim-pm";
  query.updatePreview();
  setup.updatePreview();
  tasks.updatePreview();
  assert.equal(document.getElementById("ccNextCmd").textContent, "npx slim-pm next --json");
  assert.equal(document.getElementById("ccBuildCmd").textContent, "npx slim-pm build");
  assert.equal(document.getElementById("ccAddCmd").textContent, 'npx slim-pm add P1 "Add tests"');
});
