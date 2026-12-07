import { icon } from "./base/icons.js";
import { hasActiveFilters, showsTaskFilters } from "./model/selectors.js";

export function createShell({ document, host, t, isSidebarVisible, renderFilterPills, actions }) {
  function initIcons() {
    document.getElementById("menuToggle").innerHTML = '<span class="icon">' + icon("menu") + "</span>";
    document.getElementById("logoFallback").innerHTML = icon("layers");
    document.getElementById("logoImg").onerror = () => {
      document.getElementById("logoImg").style.display = "none";
      document.getElementById("logoFallback").style.display = "inline-flex";
    };
    document.getElementById("syncBadgeIcon").innerHTML = icon("cloud");
    document.getElementById("commandCenterIcon").innerHTML = icon("bolt");
    document.getElementById("searchIcon").innerHTML = icon("search");
    document.getElementById("rebuildBtn").innerHTML = '<span class="icon">' + icon("sync") + "</span>";
  }

  function renderChrome({ view, stageMode, filters, returnLocation }) {
    const { hideDone } = filters;
    document.getElementById("connText").textContent = host || "127.0.0.1";
    document.getElementById("menuToggle").setAttribute("aria-label", t("menu"));
    document.getElementById("menuToggle").setAttribute("aria-expanded", String(isSidebarVisible()));
    document.getElementById("commandCenterLabel").textContent = t("commandCenter");
    document.getElementById("commandCenterBtn").setAttribute("aria-label", t("commandCenter"));
    const backBtn = document.getElementById("returnSourceBtn");
    backBtn.classList.toggle("open", Boolean(returnLocation));
    backBtn.textContent = t("backToSource");
    document.querySelector('[data-theme-btn="light"]').textContent = t("light");
    document.querySelector('[data-theme-btn="dark"]').textContent = t("dark");
    document.getElementById("lblSideProgress").textContent = t("progress");
    document.getElementById("lblViews").textContent = t("views");
    document.getElementById("lblTags").textContent = t("tags");
    document.getElementById("searchInput").placeholder = t("searchPh");
    document.getElementById("rebuildBtn").title = t("rebuildTitle");
    const addDecisionBtn = document.getElementById("addDecisionBtn");
    const addTaskBtn = document.getElementById("addTaskBtn");
    const addStageBtn = document.getElementById("addStageBtn");
    addDecisionBtn.innerHTML = '<span class="icon">' + icon("plus") + '</span><span>' + t("ccDecisionHeading") + "</span>";
    addTaskBtn.innerHTML = '<span class="icon">' + icon("plus") + '</span><span>' + t("newTask") + "</span>";
    addStageBtn.innerHTML = '<span class="icon">' + icon("plus") + '</span><span>' + t("newStage") + "</span>";
    addDecisionBtn.style.display = view === "decisions" ? "" : "none";
    addTaskBtn.style.display = view === "focus" || view === "by-tag" ? "" : "none";
    addStageBtn.style.display = view === "stages" ? "" : "none";
    document.getElementById("rebuildBtn").style.display = view === "stages" ? "" : "none";
    const hideBtn = document.getElementById("hideDoneBtn");
    hideBtn.className = "btn" + (hideDone ? " active" : "");
    hideBtn.innerHTML = '<span class="icon">' + icon("eyeOff") + '</span><span>' + t("hideDone") + "</span>";
    const fBtn = document.getElementById("filterTrigger");
    const showTaskFilters = showsTaskFilters({ view, stageMode });
    const showHideDone = showTaskFilters && view !== "focus";
    const searchWrap = document.querySelector(".search-wrap");
    if (searchWrap) searchWrap.style.display = showTaskFilters ? "" : "none";
    fBtn.style.display = showTaskFilters ? "" : "none";
    hideBtn.style.display = showHideDone ? "" : "none";
    if (!showTaskFilters) document.getElementById("filterPopover").classList.remove("open");
    const hasAdvFilter = hasActiveFilters(view, filters);
    fBtn.className = "btn" + (hasAdvFilter ? " active" : "");
    fBtn.innerHTML = '<span class="icon">' + icon("filter") + '</span><span>' + t("filterBtn") + (hasAdvFilter ? " ●" : "") + "</span>";
    renderFilterPills(showTaskFilters);
  }

  function renderHeading({ view, stageMode }) {
    const titleMap = {
      stages: ["viewStages", "descStages"],
      focus: ["viewFocus", "descFocus"],
      "by-tag": ["viewByTag", "descByTag"],
      decisions: ["viewDecisions", "descDecisions"],
      docs: ["viewDocs", "descDocs"]
    };
    const [tk, dk] = titleMap[view] || titleMap.stages;
    document.getElementById("viewTitle").textContent = t(tk);
    document.getElementById("viewDesc").textContent = t(dk);

    const subWrap = document.getElementById("subModeWrap");
    if (view === "stages") {
      subWrap.style.display = "inline-flex";
      subWrap.innerHTML = "";
      for (const m of [
        { id: "all", ic: "layers", lbl: t("subAll") },
        { id: "compact", ic: "tree", lbl: t("subCompact") },
        { id: "markmap", ic: "map", lbl: t("subMarkmap") }
      ]) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = stageMode === m.id ? "active" : "";
        b.innerHTML = '<span class="icon" style="width:14px;height:14px;">' + icon(m.ic) + "</span><span>" + m.lbl + "</span>";
        b.onclick = () => actions.selectStageMode(m.id);
        subWrap.appendChild(b);
      }
    } else {
      subWrap.style.display = "none";
    }
  }

  function renderFooter({ tasks, docs }) {
    if (!tasks) return;
    document.getElementById("footPath").textContent = docs?.tasksFileRel || "docs/project/tasks.json";
    document.getElementById("footUpdated").textContent = tasks.updatedAt || "-";
  }

  function reflectLanguage(language) {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
    for (const button of document.querySelectorAll("#langToggle button")) {
      button.classList.toggle("active", button.dataset.lang === language);
    }
  }

  function reflectTheme(theme) {
    document.documentElement.dataset.theme = theme;
    for (const button of document.querySelectorAll("#themeToggle button")) {
      button.classList.toggle("active", button.dataset.themeBtn === theme);
    }
  }

  function mount() {
    initIcons();
    const clickActions = {
      syncBtn: actions.refresh,
      commandCenterBtn: actions.openCommandCenter,
      addDecisionBtn: actions.openDecision,
      addTaskBtn: actions.addTask,
      addStageBtn: actions.addStage,
      hideDoneBtn: actions.toggleHideDone,
      rebuildBtn: actions.rebuild,
      returnSourceBtn: actions.returnToSource
    };
    for (const [id, handler] of Object.entries(clickActions)) {
      document.getElementById(id).onclick = () => handler();
    }
    for (const button of document.querySelectorAll("#langToggle button")) {
      button.onclick = () => actions.changeLanguage(button.dataset.lang);
    }
    for (const button of document.querySelectorAll("#themeToggle button")) {
      button.onclick = () => actions.changeTheme(button.dataset.themeBtn);
    }
    document.getElementById("searchInput").addEventListener("input", (event) => {
      actions.search(event.target.value.trim());
    });
  }

  function focusSearch() {
    const input = document.getElementById("searchInput");
    input.focus();
    input.select();
  }

  return { mount, renderChrome, renderHeading, renderFooter, reflectLanguage, reflectTheme, focusSearch };
}
