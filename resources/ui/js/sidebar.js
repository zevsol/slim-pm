import { icon } from "./base/icons.js";
import { escapeHtml } from "./base/escape.js";
import { statusLabel } from "./base/i18n.js";
import { flattenNodes, getActiveStage, getFocusCount, getTagCounts } from "./model/selectors.js";

export function createSidebar({ document, isNarrow, t, navigateToView, selectTag }) {
  function isSidebarVisible() {
    return isNarrow()
      ? document.getElementById("sidebar").classList.contains("open")
      : !document.body.classList.contains("sidebar-collapsed");
  }

  function closeSidebarOverlay() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("menuToggle").setAttribute("aria-expanded", String(isSidebarVisible()));
  }

  function toggleSidebar() {
    const sidebar = document.getElementById("sidebar");
    if (isNarrow()) {
      sidebar.classList.toggle("open");
    } else {
      document.body.classList.toggle("sidebar-collapsed");
    }
    document.getElementById("menuToggle").setAttribute("aria-expanded", String(isSidebarVisible()));
  }

  function render(tasks, { view, filters }) {
    const { filterTag } = filters;
    if (!tasks) return;
    document.getElementById("sideProjectName").textContent = tasks.project;
    const activeStage = getActiveStage(tasks);
    document.getElementById("sideStageBadge").textContent = activeStage ? activeStage.id : "-";
    const pct = tasks.projectTotal > 0 ? Math.round((tasks.projectDone / tasks.projectTotal) * 100) : 0;
    document.getElementById("sideProgText").textContent = tasks.projectDone + "/" + tasks.projectTotal + " · " + pct + "%";
    document.getElementById("sideProgFill").style.width = pct + "%";

    const c = tasks.counts || { doing: 0, review: 0, done: 0, todo: 0, blocked: 0, ready: 0 };
    const countsEl = document.getElementById("sideCounts");
    countsEl.innerHTML = "";
    const statDefs = [
      { cls: "doing", val: c.doing, lbl: statusLabel("doing", t) },
      { cls: "done", val: c.done, lbl: statusLabel("done", t) },
      { cls: "todo", val: c.todo, lbl: statusLabel("todo", t) }
    ];
    if (c.review > 0) statDefs.splice(1, 0, { cls: "review", val: c.review, lbl: statusLabel("review", t) });
    if (c.blocked > 0) statDefs.push({ cls: "blocked", val: c.blocked, lbl: statusLabel("blocked", t) });
    for (const sd of statDefs) {
      const sp = document.createElement("span");
      sp.className = "dot-stat";
      sp.innerHTML = '<span class="dot ' + sd.cls + '"></span><span>' + escapeHtml(String(sd.val)) + " " + escapeHtml(sd.lbl) + "</span>";
      countsEl.appendChild(sp);
    }

    const nodes = flattenNodes(tasks.roots);
    const focusCount = getFocusCount(nodes);

    const navEl = document.getElementById("sideNav");
    navEl.innerHTML = "";
    const navItems = [
      { id: "focus", ic: "focus", label: t("viewFocus"), badge: focusCount > 0 ? String(focusCount) : "" },
      { id: "stages", ic: "layers", label: t("viewStages") },
      { id: "by-tag", ic: "tag", label: t("viewByTag") },
      { id: "decisions", ic: "dec", label: t("viewDecisions"), tagMuted: "DEC" },
      { id: "docs", ic: "doc", label: t("viewDocs"), tagMuted: "MD" }
    ];
    for (const it of navItems) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "nav-btn" + (view === it.id ? " active" : "");
      b.innerHTML =
        '<span class="nav-btn-left"><span class="icon">' + icon(it.ic) + "</span><span>" + it.label + "</span></span>" +
        (it.badge ? '<span class="nav-badge mono">' + it.badge + "</span>" : "") +
        (it.tagMuted ? '<span class="nav-tag-muted mono">' + it.tagMuted + "</span>" : "");
      b.onclick = () => navigateToView(it.id);
      navEl.appendChild(b);
    }

    const tagEl = document.getElementById("sideTags");
    tagEl.innerHTML = "";
    const tagCounts = getTagCounts(nodes);
    if ((tasks.allTags || []).length > 0) {
      const allBtn = document.createElement("button");
      allBtn.type = "button";
      allBtn.className = "side-tag-btn" + (!filterTag ? " active" : "");
      allBtn.innerHTML = "<span>" + t("allTags") + '</span><span class="mono">' + tasks.allTags.length + "</span>";
      allBtn.onclick = () => selectTag("");
      tagEl.appendChild(allBtn);

      for (const tg of tasks.allTags) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "side-tag-btn mono" + (filterTag.toLowerCase() === tg.toLowerCase() ? " active" : "");
        b.innerHTML = "<span>#" + escapeHtml(tg) + '</span><span style="color:var(--text-faint)">' + (tagCounts.get(tg.toLowerCase()) || 0) + "</span>";
        b.onclick = () => selectTag(tg);
        tagEl.appendChild(b);
      }
    }
  }

  function mount() {
    document.getElementById("menuToggle").onclick = toggleSidebar;
  }

  function closeOnOutsideClick(target) {
    const sidebar = document.getElementById("sidebar");
    const menu = document.getElementById("menuToggle");
    if (isNarrow() && sidebar.classList.contains("open") && !sidebar.contains(target) && !menu.contains(target)) {
      closeSidebarOverlay();
    }
  }

  return { mount, render, isVisible: isSidebarVisible, closeOverlay: closeSidebarOverlay, closeOnOutsideClick };
}
