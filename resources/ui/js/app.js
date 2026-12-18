import { createTranslator } from "./base/i18n.js";
import { createApi } from "./model/api.js";
import { createPreferences } from "./model/preferences.js";
import { createProject, createProjectLoader } from "./model/project.js";
import { createWorkspace } from "./model/workspace.js";
import { createSync } from "./model/sync.js";
import { createFeedback } from "./shared/feedback.js";
import { createDialogs } from "./shared/dialog.js";
import { createTaskRowRenderer } from "./shared/task-row.js";
import { createFilters } from "./filters.js";
import { createShell } from "./shell.js";
import { createSidebar } from "./sidebar.js";
import { renderMetrics } from "./metrics.js";
import { createMarkmapView } from "./views/markmap.js";
import { createStagesView } from "./views/stages.js";
import { createFocusView } from "./views/focus.js";
import { renderByTag } from "./views/by-tag.js";
import { createDecisionsView } from "./views/decisions.js";
import { renderDocs } from "./views/docs.js";
import { createDrawer } from "./drawer.js";
import { createTaskModals } from "./modals.js";
import { createDecisionDialog } from "./modals/decision.js";
import { createCommandCenter } from "./command-center.js";
import { createNavigation } from "./actions.js";
import { createTaskActions } from "./task-actions.js";

const byId = (id) => document.getElementById(id);
const preferences = createPreferences(localStorage);
const project = createProject();
const workspace = createWorkspace();
const getTasks = () => project.snapshot().tasks;
let language = preferences.initialLanguage(document.documentElement.dataset.defaultLang, navigator.language);
const t = createTranslator(() => language);
const feedback = createFeedback({ document, clipboard: navigator.clipboard, t });
const dialogs = createDialogs(document);
const api = createApi({
  csrfToken: document.documentElement.dataset.csrf, getTaskVersion: project.getTaskVersion,
  onConflict: (message) => sync.handleConflict(message), onWrite: () => sync.noteWrite(),
  conflictMessage: () => t("writeConflict")
});
const projectLoader = createProjectLoader({ project, ...api });
const isMarkmapActive = () => {
  const { view, stageMode } = workspace.snapshot();
  return view === "stages" && stageMode === "markmap";
};
const markmap = createMarkmapView({
  document, t, request: api.request, copyText: feedback.copyText,
  onLoaded: () => { if (isMarkmapActive()) renderMain(); }
});
const invalidateMarkmap = () => markmap.invalidate(isMarkmapActive());
const renderPending = (pending) => feedback.renderPendingUpdate(pending, Boolean(drawer.getState().id));
const sync = createSync({
  project, ...api, getView: () => workspace.snapshot().view,
  getDrawerState: () => drawer.getState(), isHidden: () => document.hidden,
  renderAll, refreshDrawer: () => drawer.refresh(), invalidateMarkmap,
  onStatus: feedback.renderSyncState, onPending: renderPending,
  onError: (reason) => feedback.toast(reason, true), syncErrorMessage: () => t("syncError")
});
const navigation = createNavigation({
  workspace, project, projectLoader, preferences, markmap, getDrawer: () => drawer, getSidebar: () => sidebar,
  getFilters: () => filters, highlightDecision: (id) => decisions.highlight(id), renderAll
});
const writeActions = createTaskActions({
  request: api.request, project, loadDocsMeta: projectLoader.loadDocsMeta, getDrawer: () => drawer,
  revealAdded: navigation.revealAdded, invalidateMarkmap, renderAll, toast: feedback.toast, t
});
const filters = createFilters({ document, viewport: window, workspace, t, renderAll, setStatusFromMenu: writeActions.setStatusFromMenu });
const sidebar = createSidebar({
  document, t, isNarrow: () => matchMedia("(max-width: 860px)").matches,
  navigateToView: navigation.navigateToView, selectTag: navigation.selectTag
});
const taskModals = createTaskModals({ document, t, dialogs, getProject: project.snapshot, getWorkspace: workspace.snapshot, writeActions });
const drawer = createDrawer({
  document, t, getTasks, writeActions, copyText: feedback.copyText, renderAll,
  applyPending: sync.applyPending, renderPending,
  actions: {
    setReturnLocation: workspace.setReturnLocation,
    openDocument: navigation.openDocTarget,
    addChild: taskModals.openChild,
    split: taskModals.openSplit
  }
});
const openTask = drawer.open;
const decisions = createDecisionsView({
  document, t, copyText: feedback.copyText, openDocument: navigation.openDocTarget, openTask, renderMain
});
const commandCenter = createCommandCenter({
  document, origin: location.origin, t, dialogs, getProject: project.snapshot, getLanguage: () => language,
  defaultCliPrefix: document.documentElement.dataset.cliPrefix,
  request: api.request, writeActions, applyList: navigation.applyList, copyText: feedback.copyText, toast: feedback.toast
});
const decisionDialog = createDecisionDialog({
  document, t, dialogs, getTasks, request: api.request, toast: feedback.toast,
  onSaved: async (id) => {
    decisions.selectAndHighlight(id);
    await projectLoader.loadDocsMeta();
    renderAll();
  }
});
const shell = createShell({
  document, host: location.host, t, isSidebarVisible: sidebar.isVisible, renderFilterPills: filters.renderPills,
  actions: {
    refresh: () => sync.refresh(true), openCommandCenter: () => commandCenter.open(),
    openDecision: () => { commandCenter.refreshData(); decisionDialog.open(); },
    addTask: () => drawer.guard(taskModals.openTask), addStage: () => drawer.guard(taskModals.openStage),
    rebuild: async () => {
      const button = byId("rebuildBtn");
      button.classList.add("spinning");
      try { await writeActions.rebuild(); feedback.toast(t("rebuilt")); }
      catch (err) { feedback.toast(err.message, true); }
      finally { setTimeout(() => button.classList.remove("spinning"), 500); }
    },
    returnToSource: navigation.returnToSource,
    toggleHideDone() { workspace.setFilters({ hideDone: !workspace.snapshot().filters.hideDone }); renderAll(); },
    selectStageMode: navigation.selectStageMode,
    changeLanguage(value) {
      language = value;
      preferences.saveLanguage(value);
      shell.reflectLanguage(value);
      renderAll();
      const { id } = drawer.getState();
      if (id) drawer.populate(id, false);
    },
    changeTheme(value) { preferences.saveTheme(value); shell.reflectTheme(value); },
    search(value) { workspace.setFilters({ searchQuery: value }); renderChrome(); renderMain(); }
  }
});
const createTaskRow = createTaskRowRenderer({
  document, t, getSelection: () => ({ activeTaskId: drawer.getState().id, highlightTaskId: navigation.getHighlightTaskId() }),
  openTask, addChild: taskModals.openChild, setStatus: writeActions.setStatus,
  toggleStatusMenu: filters.toggleStatusMenu, openDocument: navigation.openDocTarget,
  toggleTag: navigation.toggleRowTag
});
const stages = createStagesView({ document, t, createTaskRow, preferences, markmap, renderMain, openTask, addChild: taskModals.openChild });
const focus = createFocusView({ document, t, createTaskRow, copyText: feedback.copyText, renderMain, startTask: writeActions.startFromFocus });

function renderMain() {
  const host = byId("mainContent");
  host.replaceChildren();
  const context = workspace.snapshot();
  const data = project.snapshot();
  if (!data.tasks) return;
  if (context.view === "stages") stages(host, data.tasks, context);
  else if (context.view === "focus") focus(host, data.tasks, context);
  else if (context.view === "by-tag") renderByTag(host, data.tasks, context, { document, t, createTaskRow });
  else if (context.view === "docs") renderDocs(host, data, { document, t, openDocument: navigation.openDocument });
  else if (context.view === "decisions") decisions.render(host, data);
}

function renderChrome() {
  shell.renderChrome(workspace.snapshot());
  commandCenter.render();
  decisionDialog.render();
  feedback.renderSyncState(sync.getStatus());
  renderPending(sync.hasPending());
}

function renderAll() {
  const context = workspace.snapshot();
  const data = project.snapshot();
  renderChrome();
  sidebar.render(data.tasks, context);
  shell.renderHeading(context);
  renderMetrics(data.tasks, context.view, { document, t, openTask });
  renderMain();
  navigation.renderTaskHighlight(document);
  shell.renderFooter(data);
}

const anchor = document.querySelector("footer");
drawer.mount(anchor);
commandCenter.mount(anchor);
decisionDialog.mount(anchor);
taskModals.mount(anchor);
sidebar.mount();
filters.mount();
shell.mount();
document.addEventListener("click", (event) => {
  sidebar.closeOnOutsideClick(event.target);
  filters.closeOnOutsideClick(event.target);
});
document.addEventListener("keydown", (event) => {
  const shortcut = event.ctrlKey || event.metaKey;
  if (shortcut && event.key.toLowerCase() === "k") {
    event.preventDefault();
    shell.focusSearch();
  } else if (event.key === "Escape") {
    if (taskModals.isOpen()) return;
    filters.closeStatusMenu();
    filters.closeFilterPopover();
    sidebar.closeOverlay();
    if (drawer.getState().id) drawer.close();
  } else if (shortcut && event.key.toLowerCase() === "s" && drawer.getState().id && !taskModals.isOpen()) {
    event.preventDefault();
    void drawer.save();
  }
});
shell.reflectTheme(preferences.initialTheme());
shell.reflectLanguage(language);
renderAll();
async function loadInitialProject() {
  try {
    await projectLoader.initialize();
    renderAll();
  } catch (err) {
    feedback.toast(err.message || String(err), true);
  }
}

void loadInitialProject();
sync.start(document);
