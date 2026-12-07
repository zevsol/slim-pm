import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { REPO_ROOT } from "./helpers.mjs";

const styleDir = path.join(REPO_ROOT, "resources", "ui", "styles");
const readStyle = (name) => fs.readFileSync(path.join(styleDir, `${name}.css`), "utf8");

test("ui loads its local stylesheets with theme tokens first", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(styles[0], "/assets/ui/styles/tokens.css");
  assert.deepEqual([...styles].sort(), fs.readdirSync(styleDir).sort().map((name) => `/assets/ui/styles/${name}`));
  assert.doesNotMatch(html, /<style\b/i);
  for (const entry of fs.readdirSync(styleDir)) {
    const source = fs.readFileSync(path.join(styleDir, entry), "utf8");
    assert.doesNotMatch(source, /\r/, entry);
    assert.doesNotMatch(source, /https?:\/\/|\bcdn\b|@import\b|url\(\s*['"]?\/\//i, entry);
  }
});

test("ui HTML regression checks for XSS escaping, parent stage Details button, drawer guards, and Markmap isolation", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline <script> in UI HTML");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "UI inline script must parse cleanly");

  // XSS escaping checks on all previously unescaped innerHTML interpolations
  assert.ok(html.includes('<span>#" + escapeHtml(tg)'));
  assert.ok(html.includes("escapeHtml(nextTask.id + \" · \" + nextTask.title)"));
  assert.ok(html.includes("escapeHtml(blockedTask.id + \" · \" + blockedTask.title)"));
  assert.ok(html.includes("escapeHtml(node.doc)"));
  assert.ok(html.includes("escapeHtml(r.id)"));
  assert.ok(html.includes("escapeHtml(r.title)"));
  assert.ok(html.includes('tag.textContent = name === t("untagged") ? name : "#" + name;'));
  assert.ok(html.includes("id.textContent = selected.id;"));

  // Parent stage Details button, drawer dirty-state guard, Escape modal check, and decoupled Markmap state
  assert.ok(html.includes("detStageBtn.onclick = (e) => { e.stopPropagation(); openDrawer(root.id); }"));
  assert.ok(html.includes('id="unsavedBar"'));
  assert.ok(html.includes("if (document.getElementById(\"modal\").open) return;"));
  assert.ok(html.includes("let markmapContent = null;"));
  assert.ok(html.includes("function invalidateMarkmap()"));
});

test("P6.2 UI keeps responsive drawer, toast, filters, contrast, and i18n constraints", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");

  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.doesNotMatch(html, /https?:\/\/|\bcdn\b/i, "UI must not load external URLs or CDNs");
  assert.doesNotMatch(html, /\b(?:alert|confirm|prompt)\s*\(/i, "UI must not use native dialogs");
  assert.match(readStyle("layout"), /@media \(max-width: 1399\.98px\)\s*\{\s*body\.drawer-open \.canvas \{ padding-right: 26px; \}/);
  assert.ok(readStyle("components").includes("body.drawer-open .toast { right: 440px; }"));
  assert.ok(readStyle("components").includes("top: 120px; bottom: auto; left: 50%; right: auto;"));
  assert.ok(readStyle("tokens").includes("--text-faint: #8296af;"));
  assert.ok(html.includes('const showTaskFilters = currentView !== "docs" && currentView !== "decisions" && !(currentView === "stages" && stageSubMode === "markmap");'));
  assert.ok(html.includes("const hasAdvFilter = hasActiveFilters();"));
  assert.ok(html.includes('mNext: "AI Next Hop"'));
  assert.ok(html.includes('mBlocked: "Blocker to Review"'));
  assert.ok(html.includes('clipboardUnavailable: "Clipboard unavailable"'));
  assert.ok(html.includes('<div class="metric-icon teal"><span class="icon" aria-hidden="true">\' + icon("check") + \'</span></div>'));
  assert.ok(html.includes('if (searchWrap) searchWrap.style.display = showTaskFilters ? "" : "none";'));
  assert.match(html, /searchInput"[\s\S]{0,120}renderStaticChrome\(\);\s*renderMain\(\);/);
});

test("P6.3 UI uses visual task selectors and structured Focus, Decisions, and Tag views", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P6.3 inline script must parse cleanly");

  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.ok(readStyle("dialogs").includes("dialog.wide { width: min(760px, 94vw)"));
  assert.ok(html.includes("function modalTagPickerMarkup()"));
  assert.ok(html.includes("collectModalTags(document.getElementById(\"modalForm\"))"));
  assert.ok(html.includes("fd.getAll(\"depends\")"));
  assert.ok(html.includes("function dependencyPickerMarkup(parentId)"));
  assert.ok(html.includes("!node.isParent && !ancestors.has(node.id)"));
  assert.ok(html.includes("function linkedDocOptionsMarkup()"));
  assert.ok(html.includes('<option value="P0">\' + t("prioP0") + \'</option>'));
  assert.ok(html.includes('<option value="P1">\' + t("prioP1") + \'</option>'));
  assert.ok(html.includes('<option value="P2">\' + t("prioP2") + \'</option>'));
  assert.ok(html.includes("const groups = ["));
  assert.ok(html.includes('key: "focusReady", rows: items.filter((it) => it.node.computedStatus === "todo" && it.node.isReady), canStart: true'));
  assert.ok(html.includes('api("/api/set", { id, status: "doing" })'));
  assert.ok(html.includes('className = "decisions-layout"'));
  assert.ok(html.includes('className = "tag-progress"'));
  assert.ok(html.includes('x.node.computedStatus === "todo" || x.node.computedStatus === "blocked"'));
  assert.ok(html.includes('focusReady: "Ready"'));
  assert.ok(html.includes('focusReady: "就绪待办"'));
});

test("P6.5 UI closes navigation loops, refreshes disk data, and completes common task actions", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P6.5 inline script must parse cleanly");

  assert.ok(html.includes('id="syncBtn"'));
  assert.ok(html.includes("function refreshFromDisk(manual = false)"));
  assert.ok(html.includes('setInterval(() => { if (!document.hidden) refreshFromDisk(false); }, 5000);'));
  assert.ok(html.includes('document.addEventListener("visibilitychange"'));
  assert.ok(html.includes("if (tasksChanged && drawerDirty)"));
  assert.ok(html.includes("if (tasksChanged) invalidateMarkmap();"));
  assert.ok(html.includes("function navigateToView(view, prepare)"));
  assert.ok(html.includes('id="returnSourceBtn"'));
  assert.ok(html.includes('openDrawer(tid, "decisions")'));
  assert.ok(html.includes('openDocTarget(node.doc, node.id)'));
  assert.ok(html.includes('setTaskStatusDirect(node, node.computedStatus === "done" ? "todo" : "done")'));
  assert.ok(html.includes('e.key.toLowerCase() === "s" && activeDrawerId'));
  assert.ok(html.includes('dlg.querySelector(\'input:not([type="hidden"]), textarea, select\')'));
  assert.ok(html.includes('id="dTitle" class="drawer-title-input" type="text" required'));
  assert.ok(html.includes("function revealNewTask(taskId)"));
  assert.ok(html.includes('(highlightTaskId === node.id ? " new-highlight" : "")'));
  assert.ok(html.includes("missingDocTitle"));
  assert.ok(html.indexOf('tabs.className = "doc-tabs";') < html.indexOf('t("missingDocTitle")'));
  assert.ok(html.includes('syncing: "正在同步..."'));
  assert.ok(html.includes('syncing: "Syncing..."'));
});

test("P9.1 toolbar actions and the new-task form are view-scoped and destination-aware", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P9.1 inline script must parse cleanly");
  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.match(readStyle("layout"), /html\s*\{[^}]*scrollbar-gutter:\s*stable;/);
  assert.ok(html.includes('id="addTaskBtn"'));
  assert.ok(html.includes('addTaskBtn.style.display = currentView === "focus" || currentView === "by-tag" ? "" : "none";'));
  assert.ok(html.includes('addStageBtn.style.display = currentView === "stages" ? "" : "none";'));
  assert.ok(html.includes('addDecisionBtn.style.display = currentView === "decisions" ? "" : "none";'));
  assert.ok(html.includes('hideBtn.style.display = showHideDone ? "" : "none";'));
  assert.ok(html.includes('const showHideDone = showTaskFilters && currentView !== "focus";'));
  assert.ok(html.includes('if (hideDone && currentView !== "focus") {'));
  assert.ok(html.includes('function openAddTaskModal()'));
  assert.match(html, /name="parent" required/);
  assert.ok(html.includes('option value="root"'));
  assert.ok(html.includes('currentView === "by-tag" && filterTag'));
  assert.ok(html.includes('for="newTaskParent"'));
  assert.ok(html.includes('id="newTaskParent"'));
  assert.ok(html.includes('for="newTaskTitle"'));
  assert.ok(html.includes('for="newTaskPriority"'));
  assert.ok(html.includes('for="modalLinkedDoc"'));
  assert.ok(html.includes('for="newTaskNote"'));
  assert.ok(html.includes('<div data-task-dependencies hidden style="grid-column:1 / -1;"></div>'));
  assert.ok(html.includes('aria-labelledby="modalTagPickerLabel"'));
  assert.ok(html.includes('newTask: "New Task"'));
  assert.ok(html.includes('newTask: "新建任务"'));
});

test("P9.1 sidebar tags preserve task views and leave Markmap mode", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const targetView = 'const targetView = ["focus", "stages", "by-tag"].includes(currentView) ? currentView : "stages";';
  const markmapExit = 'if (targetView === "stages" && stageSubMode === "markmap") stageSubMode = "all";';
  assert.equal(html.split(targetView).length - 1, 2, "All Tags and individual tags should share the task-view target rule");
  assert.equal(html.split(markmapExit).length - 1, 2, "Tag navigation should show the filtered stage list when leaving Markmap");
  assert.equal(html.split('navigateToView(targetView, () => {').length - 1, 2);
});

test("P9.1 active filters render removable bilingual pills and Clear All", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P9.1 filter-pill script must parse cleanly");
  assert.ok(html.includes('id="activeFilterPills"'));
  assert.ok(html.includes("function renderActiveFilterPills(showTaskFilters)"));
  assert.ok(html.includes('addPill(t("statusFilterLbl")'));
  assert.ok(html.includes('addPill(t("prioFilterLbl")'));
  assert.ok(html.includes('addPill(t("tags"), "#" + filterTag'));
  assert.ok(html.includes('addPill(t("searchFilter"), searchQuery'));
  assert.ok(html.includes('addPill(t("hideDone")'));
  assert.ok(html.includes('pill.onclick = () => { clear(); renderAll(); };'));
  assert.ok(html.includes('clear.onclick = clearActiveFilters;'));
  assert.ok(html.includes('pill.textContent = label + (hasValue ? ": " + value : "") + " ×";'));
  assert.ok(html.includes('bar.setAttribute("aria-label", t("activeFilters"));'));
  assert.ok(html.includes('activeFilters: "Active filters"'));
  assert.ok(html.includes('activeFilters: "当前筛选条件"'));
  assert.ok(html.includes('clearBtn.onclick = clearActiveFilters;'));
  assert.ok(html.includes('searchFilter: "Search"'));
  assert.ok(html.includes('searchFilter: "搜索"'));
  assert.ok(html.includes('removeFilter: "Remove filter"'));
  assert.ok(html.includes('removeFilter: "移除筛选"'));
});

test("P9.1 filter pills remove their own state and Clear All resets every filter", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(script, "Expected inline UI script");
  const start = script.indexOf("    function hasActiveFilters() {");
  const end = script.indexOf("    function matchesSelf(node) {", start);
  assert.ok(start >= 0 && end > start, "Expected active filter functions");
  class ElementStub {
    constructor() {
      this.children = [];
      this.attributes = {};
      this.classList = { removed: [], remove: (name) => this.classList.removed.push(name) };
    }
    replaceChildren() { this.children = []; }
    appendChild(child) { this.children.push(child); return child; }
    setAttribute(name, value) { this.attributes[name] = value; }
  }
  const bar = new ElementStub();
  const search = { value: "<img src=x>" };
  const popover = new ElementStub();
  const context = vm.createContext({
    currentView: "stages",
    filterStatus: "doing",
    filterPriority: "P1",
    filterTag: "feature",
    searchQuery: "<img src=x>",
    hideDone: true,
    document: {
      getElementById: (id) => ({ activeFilterPills: bar, searchInput: search, filterPopover: popover })[id],
      createElement: () => new ElementStub()
    },
    t: (key) => ({ statusFilterLbl: "Status", prioFilterLbl: "Priority", tags: "Tags", searchFilter: "Search", hideDone: "Hide done", clearFilters: "Clear Filters", removeFilter: "Remove filter", activeFilters: "Active filters", filterReady: "Ready" })[key] || key,
    statusLabel: (status) => status[0].toUpperCase() + status.slice(1),
    renderAll: () => { context.renderCount = (context.renderCount || 0) + 1; }
  });
  vm.runInContext(script.slice(start, end), context);
  vm.runInContext("renderActiveFilterPills(true)", context);
  assert.equal(bar.hidden, false);
  assert.equal(bar.attributes["aria-label"], "Active filters");
  assert.deepEqual(bar.children.map((pill) => pill.textContent), [
    "Status: Doing ×", "Priority: P1 ×", "Tags: #feature ×", "Search: <img src=x> ×", "Hide done ×", "Clear Filters"
  ]);
  context.currentView = "focus";
  vm.runInContext("renderActiveFilterPills(true)", context);
  assert.equal(bar.children.some((pill) => pill.textContent.startsWith("Hide done")), false);
  assert.equal(context.hideDone, true, "Changing views should preserve the existing filter state");
  context.currentView = "stages";
  vm.runInContext("renderActiveFilterPills(true)", context);

  for (const pill of bar.children.slice(0, 5)) pill.onclick();
  assert.equal(context.filterStatus, "all");
  assert.equal(context.filterPriority, "all");
  assert.equal(context.filterTag, "");
  assert.equal(context.searchQuery, "");
  assert.equal(context.hideDone, false);
  assert.equal(search.value, "");
  bar.children[5].onclick();
  assert.deepEqual(popover.classList.removed, ["open"]);
  assert.equal(context.renderCount, 6);

  context.hideDone = true;
  context.currentView = "stages";
  assert.equal(vm.runInContext("hasActiveFilters()", context), true);
  vm.runInContext("renderActiveFilterPills(true)", context);
  assert.deepEqual(bar.children.map((pill) => pill.textContent), ["Hide done ×", "Clear Filters"]);
  context.currentView = "focus";
  assert.equal(vm.runInContext("hasActiveFilters()", context), false);
  vm.runInContext("renderActiveFilterPills(true)", context);
  assert.equal(bar.hidden, true);
  assert.equal(bar.children.length, 0);
  assert.equal(context.hideDone, true, "Focus should ignore but preserve the hide-done setting");
});

test("P6.6 UI exposes bilingual review status, Focus batch selection, and a review package", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P6.6 inline script must parse cleanly");

  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.ok(html.includes('statusReview: "Review"'));
  assert.ok(html.includes('statusReview: "待审查"'));
  assert.ok(html.includes('const STATUS_KEYS = ["todo", "doing", "review", "done", "blocked", "dropped"]'));
  assert.ok(html.includes('key: "focusReview"'));
  assert.match(html, /const focusCount = flattenNodes\(state\.roots\)\.filter\([\s\S]*?node\.isReady[\s\S]*?node\.computedStatus === "review"/);
  assert.ok(html.includes("selectedReviewTaskIds"));
  assert.ok(html.includes("function copyReviewPackage()"));
  assert.ok(html.includes("JSON.stringify(tasks, null, 2)"));
  assert.ok(html.includes('reviewPrompt: "Review each task against the current repository'));
  assert.ok(html.includes('reviewPrompt: "请根据当前代码和任务关联文档逐项审查。'));
  assert.ok(html.includes('{ status: "review", value: review }'));
  assert.doesNotMatch(html, /https?:\/\/|\bcdn\b/i);
  assert.doesNotMatch(html, /(?:window\s*\.\s*)?\b(?:alert|confirm)\s*\(/i);
});

test("P6.4 command center UI stays bilingual, local-only, and LF formatted", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "Command Center inline script must parse cleanly");
  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.doesNotMatch(html, /https?:\/\/|\bcdn\b/i);
  assert.doesNotMatch(html, /(?:window\s*\.\s*)?\b(?:alert|confirm)\s*\(/i);
  assert.ok(html.includes('id="commandCenterBtn"'));
  assert.ok(html.includes('id="commandCenterDialog"'));
  assert.ok(html.includes('id="ccSearchInput"'));
  assert.ok(html.includes('id="addDecisionBtn"'));
  assert.ok(html.includes('id="decisionDialog"'));
  assert.ok(html.includes('id="ccApproverChips"'));
  assert.ok(html.includes('id="ccDecisionApprover"'));
  assert.ok(html.includes("function dependencyPickerMarkup("));
  assert.ok(html.includes("function linkedDocOptionsMarkup("));
  assert.ok(html.includes("decisions-layout"));
  assert.ok(html.includes("doc-content"));
  assert.match(readStyle("layout"), /\.canvas\s*\{[^}]*max-width: none;/);
  assert.ok(readStyle("tasks").includes(".by-tag-grid"));
  assert.ok(readStyle("decisions").includes(".dec-inspector"));
  assert.ok(readStyle("command-center").includes("backdrop-filter: blur(24px)"));
  assert.ok(readStyle("dialogs").includes("overscroll-behavior: contain"));
  assert.ok(readStyle("layout").includes("body.modal-open { overflow: hidden; }"));
  for (const cmd of ["install", "init", "next", "list", "add", "edit", "set", "split", "remove", "build", "ui"]) {
    assert.ok(html.includes(`data-cc-tab="${cmd}"`), `Command Center must include ${cmd} command`);
  }
  assert.ok(html.includes('npx slim-pm install'));
  assert.ok(html.includes('npx slim-pm next --json'));
  assert.ok(html.includes('npx slim-pm build'));
  assert.ok(html.includes('api("/api/install/preview"'));
  assert.ok(html.includes('api("/api/install/apply"'));
  assert.ok(html.includes('api("/api/next")'));
  assert.ok(html.includes('api("/api/build", {})'));
  assert.ok(html.includes('api("/api/decision/preview"'));
  assert.ok(html.includes('api("/api/decision"'));
  assert.ok(html.includes('ccInstallHeading: "Install"'));
  assert.ok(html.includes('ccInstallHeading: "安装"'));
  assert.ok(html.includes('commandCenter: "Command Center"'));
  assert.ok(html.includes('commandCenter: "命令中心"'));
});

test("P4.8 review-first AI handoff rule is synced across AGENTS.md, SKILL.md, and UI Next prompt", () => {
  const agents = fs.readFileSync(path.join(REPO_ROOT, "AGENTS.md"), "utf8");
  const skill = fs.readFileSync(path.join(REPO_ROOT, "SKILL.md"), "utf8");
  const ui = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  assert.ok(agents.includes("set <id> review"));
  assert.match(agents, /Never mark a task `done` unilaterally/);
  assert.ok(skill.includes("todo -> doing -> review -> done"));
  assert.ok(skill.includes("pm.mjs set <id> review"));
  assert.ok(ui.includes("set the task status to review for human review"));
  assert.ok(ui.includes("设为 review 等待人工审查"));
});
