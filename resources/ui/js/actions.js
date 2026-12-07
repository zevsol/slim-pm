import { findRootContaining, flattenNodes, getSidebarTagView, toggleTagFilter } from "./model/selectors.js";

export function createNavigation({
  workspace, project, projectLoader, preferences, markmap, getDrawer, getSidebar, getFilters,
  highlightDecision, renderAll
}) {
  let highlightTaskId = "";

  function navigateToView(view, prepare) {
    const drawer = getDrawer();
    return drawer.guard(() => {
      if (drawer.getState().id) drawer.close(true);
      workspace.setReturnLocation(null);
      workspace.setView(view);
      getSidebar().closeOverlay();
      prepare?.();
      if (view === "stages" && workspace.snapshot().stageMode === "markmap" && !markmap.hasContent()) {
        return markmap.load().then(renderAll);
      }
      if ((view === "decisions" || view === "docs") && !project.snapshot().docs) {
        return projectLoader.loadDocsMeta().then(renderAll);
      }
      renderAll();
    });
  }

  function selectTag(tag) {
    const target = getSidebarTagView(workspace.snapshot().view);
    return navigateToView(target, () => {
      const { stageMode, filters } = workspace.snapshot();
      if (target === "stages" && stageMode === "markmap") workspace.setStageMode("all");
      workspace.setFilters({ filterTag: tag ? toggleTagFilter(filters.filterTag, tag) : "" });
    });
  }

  function toggleRowTag(tag) {
    workspace.setFilters({ filterTag: toggleTagFilter(workspace.snapshot().filters.filterTag, tag) });
    renderAll();
  }

  function selectStageMode(mode) {
    workspace.setStageMode(mode);
    if (mode === "markmap") return markmap.load().then(renderAll);
    renderAll();
  }

  async function openDocument(path) {
    await projectLoader.openDocument(path);
    renderAll();
  }

  function openDocTarget(reference, taskId = getDrawer().getState().id) {
    const destination = String(reference || "").trim();
    if (!destination) return;
    const drawer = getDrawer();
    return drawer.guard(() => {
      if (drawer.getState().id) drawer.close(true);
      workspace.setReturnLocation({ view: workspace.snapshot().view, taskId: taskId || null });
      getSidebar().closeOverlay();
      if (/^DEC-\d+/i.test(destination)) {
        highlightDecision(destination);
        workspace.setView("decisions");
        return projectLoader.loadDocsMeta().then(renderAll);
      }
      workspace.setView("docs");
      return openDocument(destination);
    });
  }

  function returnToSource() {
    const source = workspace.snapshot().returnLocation;
    if (!source) return;
    const drawer = getDrawer();
    return drawer.guard(() => {
      if (drawer.getState().id) drawer.close(true);
      workspace.setReturnLocation(null);
      workspace.setView(source.view);
      getSidebar().closeOverlay();
      renderAll();
      if (source.taskId) drawer.open(source.taskId);
    });
  }

  function applyList(filters, closeDialog) {
    workspace.setFilters(filters);
    getFilters().setSearchInput(filters.searchQuery);
    workspace.setView("stages");
    workspace.setStageMode("all");
    closeDialog();
    renderAll();
  }

  function revealAdded(previousIds) {
    const { tasks } = project.snapshot();
    const added = flattenNodes(tasks.roots).find(({ node }) => !previousIds.has(node.id))?.node;
    if (!added) return;
    const root = findRootContaining(tasks, added.id);
    const drawer = getDrawer();
    if (drawer.getState().id) drawer.close(true);
    workspace.setReturnLocation(null);
    getSidebar().closeOverlay();
    preferences.setStageCollapsed(tasks.project, root.id, false);
    workspace.setView("stages");
    workspace.setStageMode("all");
    workspace.resetFilters();
    getFilters().resetSearchInput();
    highlightTaskId = added.id;
    renderAll();
  }

  function renderTaskHighlight(document) {
    if (!highlightTaskId) return;
    const target = document.querySelector('[data-task-id="' + CSS.escape(highlightTaskId) + '"]');
    if (!target) return;
    target.scrollIntoView({ block: "center", behavior: "smooth" });
    const currentId = highlightTaskId;
    setTimeout(() => {
      if (highlightTaskId !== currentId) return;
      target.classList.remove("new-highlight");
      highlightTaskId = "";
    }, 2500);
  }

  return {
    navigateToView, selectTag, toggleRowTag, selectStageMode, openDocument, openDocTarget,
    returnToSource, applyList, revealAdded, renderTaskHighlight,
    getHighlightTaskId: () => highlightTaskId
  };
}
