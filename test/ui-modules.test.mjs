import test from "node:test";
import assert from "node:assert/strict";
import { createNavigation } from "../resources/ui/js/actions.js";
import { createTranslator, messages, statusLabel } from "../resources/ui/js/base/i18n.js";
import { createSetupCommands } from "../resources/ui/js/commands/setup-commands.js";
import { createApi } from "../resources/ui/js/model/api.js";
import { createPreferences } from "../resources/ui/js/model/preferences.js";
import { createProject, createProjectLoader } from "../resources/ui/js/model/project.js";
import {
  findNodeById, findRootContaining, flattenNodes, getActiveStage, getFocusCount, getSidebarTagView,
  getTagCounts, hasActiveFilters, matchesSelf, matchesTree, selectMetrics, showsTaskFilters, toggleTagFilter
} from "../resources/ui/js/model/selectors.js";
import { createSync } from "../resources/ui/js/model/sync.js";
import { createWorkspace, DEFAULT_FILTERS } from "../resources/ui/js/model/workspace.js";
import { dependencyPickerMarkup, linkedDocOptionsMarkup } from "../resources/ui/js/modals/task-pickers.js";
import { createDialogs } from "../resources/ui/js/shared/dialog.js";
import { createFeedback } from "../resources/ui/js/shared/feedback.js";
import { renderMarkdownHtml } from "../resources/ui/js/shared/markdown.js";
import { createFilters } from "../resources/ui/js/filters.js";
import { createTaskActions } from "../resources/ui/js/task-actions.js";
import { createMarkmapView } from "../resources/ui/js/views/markmap.js";

test("UI translation keys stay bilingual and lookups follow the active language", () => {
  assert.deepEqual(Object.keys(messages.en).sort(), Object.keys(messages.zh).sort());
  for (const dictionary of Object.values(messages)) {
    assert.ok(Object.values(dictionary).every((value) => typeof value === "string" && value.trim().length));
  }
  let language = "en";
  const t = createTranslator(() => language);
  assert.equal(t("focusReview"), "Review");
  assert.match(t("ccNextHeading"), /AI/);
  assert.match(t("reviewPrompt"), /CHANGES_REQUESTED/);
  language = "zh";
  assert.equal(t("focusReview"), "待审查");
  assert.equal(statusLabel("review", t), "待审查");
  assert.equal(t("missingKey"), "missingKey");
});

test("UI API attaches the current task-file version and CSRF and distinguishes previews and conflicts", async () => {
  const calls = [];
  let writes = 0;
  let version = "v1";
  let conflicts = 0;
  const api = createApi({
    csrfToken: "session-token",
    getTaskVersion: () => version,
    conflictMessage: () => "stale task data",
    onConflict: (message) => { assert.equal(message, "stale task data"); conflicts++; },
    onWrite: () => { writes++; },
    fetchRequest: async (url, options) => {
      calls.push({ url, options, body: options.body && JSON.parse(options.body) });
      if (url === "/api/note") return { status: 409, ok: false, json: async () => ({ currentUpdatedAt: "v3" }) };
      if (url.startsWith("/api/doc?")) return { status: 404, ok: false, json: async () => ({ error: "Missing file" }) };
      return { status: 200, ok: true, json: async () => ({}) };
    }
  });
  await api.request("/api/tasks");
  await api.request("/api/set", { id: "P1", status: "doing" });
  version = "v2";
  await api.request("/api/install/preview", { targets: ["agents"] }, { mutates: false });
  await assert.rejects(api.request("/api/note", { id: "P1", note: "draft" }), /stale task data/);
  assert.deepEqual(await api.readDocument("notes/P1 & P2.md"), {
    path: "notes/P1 & P2.md", content: "", missing: true, error: "Missing file"
  });
  assert.deepEqual(calls[0].options, { cache: "no-store" });
  assert.equal(calls[1].options.method, "POST");
  assert.equal(calls[1].options.headers["X-Slim-PM-Token"], "session-token");
  assert.equal(calls[1].options.headers["Content-Type"], "application/json");
  assert.equal(calls[1].body.expectedUpdatedAt, "v1");
  assert.equal(calls[2].body.expectedUpdatedAt, undefined);
  assert.equal(calls[3].body.expectedUpdatedAt, "v2");
  assert.equal(calls[4].url, "/api/doc?file=notes%2FP1%20%26%20P2.md");
  assert.equal(writes, 1);
  assert.equal(conflicts, 1);
});

test("project initialization and document loads stay independent of workspace state", async () => {
  const project = createProject();
  const workspace = createWorkspace();
  const tasks = { roots: [], updatedAt: "file-version" };
  const docs = { files: [{ name: "overview.md" }], decisions: [] };
  const loaded = [];
  const loader = createProjectLoader({
    project,
    request: async (url) => url === "/api/tasks" ? tasks : docs,
    readDocument: async (path) => {
      loaded.push(path);
      return { path, content: "document body" };
    }
  });
  await loader.initialize();
  assert.equal(project.snapshot().tasks, tasks);
  assert.equal(project.snapshot().docs, docs);
  assert.equal(project.getTaskVersion(), "file-version");
  assert.equal(project.snapshot().docPath, "overview.md");
  await loader.openDocument("notes/P1.md");
  await loader.loadDocsMeta();
  assert.deepEqual(loaded, ["overview.md", "notes/P1.md"]);
  assert.equal(project.snapshot().activeDoc.path, "notes/P1.md");
  assert.deepEqual(workspace.snapshot(), { view: "stages", stageMode: "all", returnLocation: null, filters: DEFAULT_FILTERS });
});

test("tree and filter selectors preserve search, visibility and readiness rules", () => {
  const ready = { id: "P1.1", title: "Build", assignee: "Codex", tags: ["Dev"], children: [], computedStatus: "todo", isReady: true, priority: "P0" };
  const working = { id: "P1.2", title: "Verify", tags: ["dev"], children: [], computedStatus: "doing", isReady: true };
  const review = { id: "P1.3", title: "Review", children: [], computedStatus: "review" };
  const blocked = { id: "P1.4", title: "Blocked", children: [], computedStatus: "blocked" };
  const done = { id: "P1.5", title: "Done", children: [], computedStatus: "done" };
  const root = { id: "P1", title: "Stage", children: [ready, working, review, blocked, done], isParent: true, computedStatus: "doing" };
  const tasks = { roots: [root] };
  const nodes = flattenNodes(tasks.roots);
  const filters = { ...DEFAULT_FILTERS, filterStatus: "ready", filterTag: "DEV", searchQuery: "CODEX" };
  assert.deepEqual(nodes.map(({ depth }) => depth), [0, 1, 1, 1, 1, 1]);
  assert.equal(nodes[1].rootTitle, "Stage");
  assert.equal(findNodeById(tasks, ready.id), ready);
  assert.equal(findRootContaining(tasks, ready.id), root);
  assert.equal(getActiveStage(tasks), root);
  assert.equal(getTagCounts(nodes).get("dev"), 2);
  assert.equal(getFocusCount(nodes), 3);
  assert.equal(matchesSelf(root, filters), false);
  assert.equal(matchesSelf(ready, filters), true);
  assert.equal(matchesSelf(working, filters), false);
  assert.equal(matchesTree(root, filters), true);
  assert.equal(matchesSelf(done, { ...DEFAULT_FILTERS, hideDone: true }), false);
  assert.equal(hasActiveFilters("focus", { ...DEFAULT_FILTERS, hideDone: true }), false);
  assert.deepEqual(selectMetrics(tasks), { nextTask: working, blockedTask: blocked });
  assert.equal(getSidebarTagView("by-tag"), "by-tag");
  assert.equal(getSidebarTagView("docs"), "stages");
  assert.equal(toggleTagFilter("dev", "Dev"), "");
  assert.equal(showsTaskFilters({ view: "stages", stageMode: "markmap" }), false);
  assert.equal(showsTaskFilters({ view: "stages", stageMode: "compact" }), true);
});

test("preferences preserve language precedence, the theme and project-local fold values", () => {
  const saved = new Map();
  const preferences = createPreferences({
    getItem: (key) => saved.get(key),
    setItem: (key, value) => { saved.set(key, value); }
  });
  assert.equal(preferences.initialTheme(), "light");
  assert.equal(preferences.initialLanguage("auto", "zh-Hans"), "zh");
  assert.equal(preferences.initialLanguage("en", "zh-Hans"), "en");
  preferences.saveLanguage("zh");
  preferences.saveTheme("dark");
  assert.equal(preferences.initialLanguage("en", "en"), "zh");
  assert.equal(preferences.initialTheme(), "dark");
  const stage = { id: "P1", computedStatus: "done", fold: false };
  assert.equal(preferences.isStageCollapsed("A", stage), true);
  preferences.setStageCollapsed("A", stage.id, false);
  assert.equal(preferences.isStageCollapsed("A", stage), false);
  assert.equal(preferences.isStageCollapsed("B", stage), true);
  saved.set("slim-pm:collapsed:A", "not json");
  assert.equal(preferences.isStageCollapsed("A", stage), true);
});

test("refresh stages external tasks while the drawer is dirty and discards in-flight data after a write", async () => {
  const project = createProject();
  project.setTasks({ updatedAt: "initial" });
  project.setDocumentPath("README.md");
  let dirty = true;
  let diskTasks = { updatedAt: "external" };
  const events = [];
  const sync = createSync({
    project,
    request: async (url) => url === "/api/tasks" ? diskTasks : { files: [] },
    readDocument: async (path) => ({ path, content: "external document" }),
    getView: () => "docs",
    getDrawerState: () => ({ id: "P1", dirty }),
    isHidden: () => false,
    renderAll: () => events.push("render"),
    refreshDrawer: () => events.push("drawer"),
    invalidateMarkmap: () => events.push("invalidate"),
    onStatus: (status) => events.push(status),
    onPending: (pending) => events.push(pending),
    onError: assert.fail,
    syncErrorMessage: () => "Sync failed"
  });
  await sync.refresh();
  assert.equal(project.getTaskVersion(), "initial");
  assert.deepEqual(events.splice(0), ["syncing", true, "pending", "render"]);
  await sync.refresh();
  assert.deepEqual(events.splice(0), ["syncing", true, "pending"]);
  assert.equal(sync.hasPending(), true);
  dirty = false;
  sync.applyPending();
  assert.equal(project.getTaskVersion(), "external");
  assert.equal(project.snapshot().activeDoc.content, "external document");
  assert.deepEqual(events.splice(0), [false, "synced", "render", "drawer"]);

  diskTasks = { updatedAt: "older than local write" };
  const inFlight = sync.refresh();
  sync.noteWrite();
  project.setTasks({ updatedAt: "local" });
  await inFlight;
  assert.equal(project.getTaskVersion(), "local");
  assert.deepEqual(events.splice(0), ["syncing", false, "synced"]);

  diskTasks = { updatedAt: "new external" };
  await sync.refresh();
  assert.equal(project.getTaskVersion(), "new external");
  assert.deepEqual(events, ["syncing", false, "synced", "invalidate", "drawer", "render"]);
});

test("filter pills escape through textContent, remove independently and preserve hidden focus filters", () => {
  class Element {
    children = [];
    attributes = {};
    classList = { remove: () => {} };
    setAttribute(key, value) { this.attributes[key] = value; }
    replaceChildren() { this.children = []; }
    appendChild(element) { this.children.push(element); }
  }
  const bar = new Element();
  const search = { value: "<img src=x>" };
  const popover = new Element();
  const document = {
    getElementById: (id) => ({ activeFilterPills: bar, searchInput: search, filterPopover: popover })[id],
    createElement: () => new Element()
  };
  const workspace = createWorkspace();
  workspace.setFilters({ filterStatus: "doing", filterPriority: "P1", filterTag: "feature", searchQuery: search.value, hideDone: true });
  let renders = 0;
  const filters = createFilters({ document, workspace, t: createTranslator(() => "en"), renderAll: () => { renders++; } });
  filters.renderPills(true);
  assert.equal(bar.attributes["aria-label"], "Active filters");
  assert.deepEqual(bar.children.map((element) => element.textContent), [
    "Status: Doing ×", "Priority: P1 ×", "Tags: #feature ×", "Search: <img src=x> ×", "Hide done ×", "Clear Filters"
  ]);
  for (const pill of bar.children.slice(0, 4)) pill.onclick();
  assert.deepEqual(workspace.snapshot().filters, { ...DEFAULT_FILTERS, hideDone: true });
  assert.equal(search.value, "");
  workspace.setView("focus");
  filters.renderPills(true);
  assert.equal(bar.hidden, true);
  assert.equal(workspace.snapshot().filters.hideDone, true);
  workspace.setView("stages");
  filters.renderPills(true);
  bar.children.at(-1).onclick();
  assert.deepEqual(workspace.snapshot().filters, DEFAULT_FILTERS);
  assert.equal(renders, 5);
});

test("Markdown preserves supported formatting and escapes HTML in text, tables and code", () => {
  const html = renderMarkdownHtml("# A <em>\n\n- **strong**\n\n| Col |\n| --- |\n| <img> |\n\n" +
    String.fromCharCode(96).repeat(3) + "\n<script>bad</script>");
  assert.match(html, /<h1>A &lt;em&gt;<\/h1>/);
  assert.match(html, /<li><strong>strong<\/strong><\/li>/);
  assert.match(html, /<td>&lt;img&gt;<\/td>/);
  assert.match(html, /&lt;script&gt;bad&lt;\/script&gt;[\s\S]*<\/code><\/pre>/);
  assert.doesNotMatch(html, /<(?:img|script|em)\b/);
});

test("dialog lifecycle keeps the body locked until the last dialog closes", async () => {
  const openDialogs = new Set();
  const bodyClasses = new Set();
  class Dialog extends EventTarget {
    get open() { return openDialogs.has(this); }
    showModal() { openDialogs.add(this); }
    close() {
      openDialogs.delete(this);
      this.dispatchEvent(new Event("close"));
    }
  }
  const dialogs = createDialogs({
    body: { classList: { toggle: (name, on) => on ? bodyClasses.add(name) : bodyClasses.delete(name) } },
    querySelector: () => openDialogs.values().next().value
  });
  const first = new Dialog();
  const second = new Dialog();
  dialogs.mount(first);
  dialogs.mount(second);
  await new Promise((resolve) => dialogs.open(first, resolve));
  assert.equal(bodyClasses.has("modal-open"), true);
  dialogs.open(second);
  second.close();
  assert.equal(bodyClasses.has("modal-open"), true);
  first.close();
  assert.equal(bodyClasses.has("modal-open"), false);
});

test("feedback renders localized sync state and preserves the drawer pending indicator", () => {
  let indicatorOpen;
  const elements = {
    syncBtn: { dataset: {} },
    syncText: {},
    syncBadgeIcon: {},
    externalUpdateNote: { classList: { toggle: (_className, show) => { indicatorOpen = show; } } }
  };
  const feedback = createFeedback({
    document: { getElementById: (id) => elements[id] },
    t: createTranslator(() => "zh")
  });
  feedback.renderSyncState("pending");
  assert.equal(elements.syncBtn.dataset.sync, "pending");
  assert.equal(elements.syncText.textContent, "磁盘有更新");
  feedback.renderPendingUpdate(true, false);
  assert.equal(indicatorOpen, false);
  feedback.renderPendingUpdate(true, true);
  assert.equal(indicatorOpen, true);
  feedback.renderPendingUpdate(false, true);
  assert.equal(indicatorOpen, false);
  assert.equal(elements.externalUpdateNote.textContent, "");
});

test("Markmap caches its own file and supports independent invalidation", async () => {
  const requests = [];
  let loads = 0;
  const markmap = createMarkmapView({
    request: async (path) => { requests.push(path); return { content: "# roadmap" }; },
    onLoaded: () => { loads++; }
  });
  await markmap.load();
  await markmap.load();
  assert.equal(markmap.hasContent(), true);
  assert.equal(loads, 1);
  markmap.invalidate();
  assert.equal(markmap.hasContent(), false);
  await markmap.load();
  assert.equal(loads, 2);
  assert.deepEqual(requests, ["/api/doc?file=roadmap.markmap.md", "/api/doc?file=roadmap.markmap.md"]);
});

test("document navigation waits for the drawer guard and restores its source on return", async () => {
  const workspace = createWorkspace();
  const project = createProject();
  workspace.setView("focus");
  let id = "P1.1";
  let dirty = true;
  let continuation;
  const events = [];
  const drawer = {
    getState: () => ({ id, dirty }),
    guard(action) {
      if (!dirty) return action();
      continuation = action;
      return false;
    },
    close(force) { assert.equal(force, true); id = null; events.push("close"); },
    open(taskId) { id = taskId; events.push(["open", taskId]); }
  };
  const navigation = createNavigation({
    workspace, project, getDrawer: () => drawer, getSidebar: () => ({ closeOverlay: () => events.push("overlay") }),
    projectLoader: { loadDocsMeta: async () => { events.push("docs"); } },
    highlightDecision: (decisionId) => events.push(["decision", decisionId]),
    renderAll: () => events.push("render")
  });
  assert.equal(navigation.openDocTarget("dec-001"), false);
  assert.equal(workspace.snapshot().view, "focus");
  assert.deepEqual(events, []);
  dirty = false;
  await continuation();
  assert.equal(workspace.snapshot().view, "decisions");
  assert.deepEqual(workspace.snapshot().returnLocation, { view: "focus", taskId: "P1.1" });
  assert.deepEqual(events.splice(0), ["close", "overlay", ["decision", "dec-001"], "docs", "render"]);
  navigation.returnToSource();
  assert.equal(id, "P1.1");
  assert.equal(workspace.snapshot().view, "focus");
  assert.equal(workspace.snapshot().returnLocation, null);
  assert.deepEqual(events, ["overlay", "render", ["open", "P1.1"]]);
});

test("a successful task write publishes state before its refresh and preserves a dirty draft", async () => {
  const project = createProject();
  const events = [];
  let dirty = true;
  const task = { id: "P1.1", computedStatus: "todo" };
  const drawer = {
    getState: () => ({ id: task.id, dirty }),
    populate: (id, reset) => events.push(["drawer", id, reset])
  };
  const actions = createTaskActions({
    request: async (endpoint, payload) => {
      assert.equal(endpoint, "/api/set");
      assert.deepEqual(payload, { id: task.id, status: "doing" });
      events.push("write");
      return { updatedAt: "after" };
    },
    project, getDrawer: () => drawer,
    invalidateMarkmap: () => events.push(["markmap", project.getTaskVersion()]),
    renderAll: () => events.push("render"),
    toast: (message) => events.push(message),
    t: createTranslator(() => "en")
  });
  await actions.setStatus(task, "doing");
  assert.deepEqual(events.splice(0), ["write", ["markmap", "after"], "render", ["drawer", "P1.1", false], "Updated P1.1 → Doing"]);
  dirty = false;
  await actions.setStatus(task, "doing");
  assert.deepEqual(events.splice(0)[3], ["drawer", "P1.1", true]);
  await actions.setStatusFromMenu(task, "doing");
  assert.deepEqual(events[3], ["drawer", "P1.1", false]);
});

test("task pickers omit ancestors and escape document and task names in markup", () => {
  const parent = { id: "P1", parent: null, isParent: true, children: [] };
  const child = { id: "P1.1", parent: "P1", title: "Child", children: [] };
  const dependency = { id: "P1.2", parent: "P1", title: '<img src="test">', children: [] };
  parent.children.push(child, dependency);
  const t = createTranslator(() => "en");
  const picker = dependencyPickerMarkup(child.id, { roots: [parent] }, t);
  assert.match(picker, /name="depends" value="P1.2"/);
  assert.match(picker, /&lt;img src=&quot;test&quot;&gt;/);
  assert.doesNotMatch(picker, /value="(?:P1|P1\.1)"|<img\b/);
  const docs = linkedDocOptionsMarkup({ files: [{ name: 'a"b.md' }], decisions: [{ id: "DEC-001", title: "<em>Record</em>" }] }, t);
  assert.match(docs, /value="a&quot;b.md"/);
  assert.match(docs, /DEC-001 · &lt;em&gt;Record&lt;\/em&gt;/);
});

test("install apply requires a fresh preview after changing the requested options", async () => {
  const elements = new Map();
  const byId = (id) => {
    if (!elements.has(id)) elements.set(id, Object.assign(new EventTarget(), { value: "", checked: false }));
    return elements.get(id);
  };
  const agents = Object.assign(new EventTarget(), { value: "agents", checked: true });
  const cursor = Object.assign(new EventTarget(), { value: "cursor", checked: false });
  const scope = Object.assign(new EventTarget(), { value: "project" });
  const force = byId("ccForce");
  const calls = [];
  const controls = createSetupCommands({
    document: {
      getElementById: byId,
      querySelector: (selector) => selector.includes("ccScope") ? scope : cursor,
      querySelectorAll: (selector) => selector.endsWith(":checked") ? [agents] : [scope, agents, cursor, force]
    },
    request: async (endpoint, payload, options) => {
      calls.push({ endpoint, payload, options });
      return { previewId: "preview", scope: "project", created: [], updated: [], skipped: [], warnings: [] };
    },
    setCommandCenterError: () => {}, t: createTranslator(() => "en")
  });
  controls.mount();
  await byId("ccInstallPreview").onclick();
  assert.equal(byId("ccInstallApply").disabled, false);
  force.checked = true;
  force.dispatchEvent(new Event("change"));
  assert.equal(byId("ccInstallApply").disabled, true);
  await byId("ccInstallApply").onclick();
  assert.equal(calls.length, 1);
  await byId("ccInstallPreview").onclick();
  await byId("ccInstallApply").onclick();
  assert.deepEqual(calls[0].options, { mutates: false });
  assert.deepEqual(calls[2], {
    endpoint: "/api/install/apply",
    payload: { targets: ["agents"], global: false, force: true, previewId: "preview" },
    options: undefined
  });
});
