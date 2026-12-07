import { icon } from "../base/icons.js";
import { escapeHtml } from "../base/escape.js";
import { hasActiveFilters, matchesTree } from "../model/selectors.js";
import { emptyMessage } from "../shared/dom.js";
import { createStageCard } from "./stage-card.js";

export function createStagesView({ document, t, createTaskRow, preferences, markmap, renderMain, openTask, addChild }) {
  return function renderStages(container, tasks, { stageMode, filters }) {
    if (stageMode === "markmap") {
      markmap.render(container);
      return;
    }

    const isStageCollapsed = (root) => preferences.isStageCollapsed(tasks.project, root);
    const toggleStage = (root) => {
      preferences.setStageCollapsed(tasks.project, root.id, !isStageCollapsed(root));
      renderMain();
    };
    const filtering = hasActiveFilters("stages", filters);
    const stageCard = (root, compact, forceExpand) => createStageCard(root, {
      document, t, collapsed: !forceExpand && isStageCollapsed(root), compact,
      matchesChild: (child) => !filtering || matchesTree(child, filters),
      createTaskRow, toggleStage, openTask, addChild
    });

    const compact = stageMode === "compact";
    const flow = document.createElement("div");
    flow.className = "stages-flow";

    const activeRoots = [];
    const doneRoots = [];
    for (const r of tasks.roots) {
      if (filtering && !matchesTree(r, filters)) continue;
      const isCompleted = r.computedStatus === "done" || r.computedStatus === "dropped";
      if (!filtering && !compact && isCompleted) doneRoots.push(r);
      else activeRoots.push(r);
    }

    for (const r of activeRoots) {
      flow.appendChild(stageCard(r, compact, filtering || compact));
    }

    if (doneRoots.length > 0) {
      const sec = document.createElement("div");
      sec.className = "completed-section";
      const hd = document.createElement("div");
      hd.className = "completed-heading";
      hd.textContent = t("completedSection") + " · " + doneRoots.length;
      sec.appendChild(hd);

      for (const r of doneRoots) {
        if (!isStageCollapsed(r)) {
          sec.appendChild(stageCard(r, false, true));
        } else {
          const bar = document.createElement("div");
          bar.className = "collapsed-bar";
          bar.onclick = () => toggleStage(r);
          bar.innerHTML =
            '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
              '<span class="icon" style="color:var(--text-faint);">' + icon("chevRight") + "</span>" +
              '<span class="done-check-badge"><span class="icon" style="width:13px;height:13px;">' + icon("check") + "</span></span>" +
              '<span class="id-chip mono">' + escapeHtml(r.id) + "</span>" +
              '<span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(r.title) + "</span>" +
            "</div>";
          const rightMeta = document.createElement("div");
          rightMeta.style.cssText = "display:flex;align-items:center;gap:8px;flex-shrink:0;";
          const cntSpan = document.createElement("span");
          cntSpan.className = "mono";
          cntSpan.style.cssText = "font-size:12px;color:var(--text-dim);";
          cntSpan.textContent = r.doneCount + "/" + r.totalCount + " · " + t("allDoneMark");
          const cDetBtn = document.createElement("button");
          cDetBtn.type = "button";
          cDetBtn.className = "btn ghost";
          cDetBtn.textContent = t("details");
          cDetBtn.onclick = (e) => { e.stopPropagation(); openTask(r.id); };
          rightMeta.appendChild(cntSpan);
          rightMeta.appendChild(cDetBtn);
          bar.appendChild(rightMeta);
          sec.appendChild(bar);
        }
      }
      flow.appendChild(sec);
    }

    if (activeRoots.length === 0 && doneRoots.length === 0) {
      container.appendChild(emptyMessage(document, t("emptyTasks")));
    } else {
      container.appendChild(flow);
    }
  };
}
