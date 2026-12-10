import { STATUS_KEYS } from "./base/constants.js";
import { icon } from "./base/icons.js";
import { statusLabel } from "./base/i18n.js";
import { hasActiveFilters } from "./model/selectors.js";

export function createFilters({ document, viewport, workspace, t, renderAll, setStatusFromMenu }) {
  let statusMenuTaskId = null;

  function setSearchInput(value) {
    const input = document.getElementById("searchInput");
    if (input) input.value = value;
  }

  function resetSearchInput() {
    setSearchInput("");
  }

  function clearFilters() {
    workspace.resetFilters();
    resetSearchInput();
    closeFilterPopover();
    renderAll();
  }

  function renderPills(showTaskFilters) {
    const bar = document.getElementById("activeFilterPills");
    if (!bar) return;
    const { view, filters } = workspace.snapshot();
    const { filterStatus, filterPriority, filterTag, searchQuery, hideDone } = filters;
    bar.setAttribute("aria-label", t("activeFilters"));
    bar.replaceChildren();
    bar.hidden = !showTaskFilters || !hasActiveFilters(view, filters);
    if (bar.hidden) return;

    function addPill(label, value, changes) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "active-filter-pill";
      button.textContent = label + (value ? ": " + value : "") + " ×";
      button.setAttribute("aria-label", t("removeFilter") + " " + label + (value ? ": " + value : ""));
      button.onclick = () => {
        workspace.setFilters(changes);
        if (Object.hasOwn(changes, "searchQuery")) resetSearchInput();
        renderAll();
      };
      bar.appendChild(button);
    }

    if (filterStatus !== "all") {
      addPill(t("statusFilterLbl"), filterStatus === "ready" ? t("filterReady") : statusLabel(filterStatus, t), { filterStatus: "all" });
    }
    if (filterPriority !== "all") addPill(t("prioFilterLbl"), filterPriority, { filterPriority: "all" });
    if (filterTag) addPill(t("tags"), "#" + filterTag, { filterTag: "" });
    if (searchQuery) addPill(t("searchFilter"), searchQuery, { searchQuery: "" });
    if (hideDone && view !== "focus") addPill(t("hideDone"), "", { hideDone: false });

    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "active-filter-clear";
    clear.textContent = t("clearFilters");
    clear.onclick = clearFilters;
    bar.appendChild(clear);
  }

  function renderFilterPopover() {
    const popover = document.getElementById("filterPopover");
    const { filters } = workspace.snapshot();
    popover.replaceChildren();

    function addGroup(title, field, items) {
      const label = document.createElement("div");
      label.className = "side-label";
      label.textContent = title;
      const row = document.createElement("div");
      row.className = "chip-row";
      for (const [value, text] of items) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "chip-btn" + (filters[field] === value ? " active" : "");
        button.textContent = text;
        button.onclick = () => {
          workspace.setFilters({ [field]: value });
          renderFilterPopover();
          renderAll();
        };
        row.appendChild(button);
      }
      popover.append(label, row);
    }

    addGroup(t("statusFilterLbl"), "filterStatus", [
      ["all", t("filterAll")], ["ready", t("filterReady")],
      ...STATUS_KEYS.map((key) => [key, statusLabel(key, t)])
    ]);
    addGroup(t("prioFilterLbl"), "filterPriority", [
      ["all", t("filterAll")], ["P0", "P0"], ["P1", "P1"], ["P2", "P2"]
    ]);
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "btn";
    clear.style.alignSelf = "flex-end";
    clear.textContent = t("clearFilters");
    clear.onclick = clearFilters;
    popover.appendChild(clear);
  }

  function closeFilterPopover() {
    document.getElementById("filterPopover").classList.remove("open");
  }

  function closeStatusMenu() {
    statusMenuTaskId = null;
    document.getElementById("statusMenu").classList.remove("open");
  }

  function toggleStatusMenu(task, anchor) {
    if (statusMenuTaskId === task.id) {
      closeStatusMenu();
      return;
    }
    const menu = document.getElementById("statusMenu");
    menu.replaceChildren();
    statusMenuTaskId = task.id;
    for (const status of STATUS_KEYS) {
      const button = document.createElement("button");
      button.type = "button";
      const current = task.computedStatus === status;
      if (current) button.className = "current";
      const label = document.createElement("span");
      label.textContent = statusLabel(status, t);
      button.appendChild(label);
      if (current) {
        const check = document.createElement("span");
        check.className = "icon";
        check.style.cssText = "width:14px;height:14px;";
        check.innerHTML = icon("check");
        button.appendChild(check);
      }
      button.onclick = (event) => {
        event.stopPropagation();
        closeStatusMenu();
        return setStatusFromMenu(task, status);
      };
      menu.appendChild(button);
    }
    const rect = anchor.getBoundingClientRect();
    menu.style.left = Math.min(rect.left, viewport.innerWidth - 165) + "px";
    menu.style.top = Math.max(12, Math.min(rect.bottom + 5, viewport.innerHeight - 240)) + "px";
    menu.classList.add("open");
  }

  function closeOnOutsideClick(target) {
    const status = document.getElementById("statusMenu");
    if (status.classList.contains("open") && !status.contains(target)) closeStatusMenu();
    const filter = document.getElementById("filterPopover");
    const trigger = document.getElementById("filterTrigger");
    if (filter.classList.contains("open") && !filter.contains(target) && !trigger.contains(target)) closeFilterPopover();
  }

  function mount() {
    document.getElementById("filterTrigger").onclick = (event) => {
      event.stopPropagation();
      const popover = document.getElementById("filterPopover");
      if (popover.classList.contains("open")) {
        closeFilterPopover();
        return;
      }
      renderFilterPopover();
      const rect = event.currentTarget.getBoundingClientRect();
      popover.style.left = Math.max(12, Math.min(rect.left, viewport.innerWidth - 325)) + "px";
      popover.style.top = (rect.bottom + 6) + "px";
      popover.classList.add("open");
    };
  }

  return {
    mount, renderPills, setSearchInput, resetSearchInput, closeFilterPopover, closeStatusMenu, toggleStatusMenu, closeOnOutsideClick
  };
}
