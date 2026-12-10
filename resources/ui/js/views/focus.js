import { PRIORITY_RANK } from "../base/constants.js";
import { flattenNodes, matchesSelf } from "../model/selectors.js";
import { emptyMessage } from "../shared/dom.js";

export function createFocusView({ document, t, createTaskRow, copyText, renderMain, startTask }) {
  const selectedReviewTaskIds = new Set();

  async function copyReviewPackage(taskData) {
    const tasks = flattenNodes(taskData.roots)
      .filter(({ node }) => !node.isParent && node.computedStatus === "review" && selectedReviewTaskIds.has(node.id))
      .map(({ node }) => ({
        id: node.id,
        title: node.title,
        priority: node.priority,
        dependsOn: node.dependsOn,
        note: node.note,
        tags: node.tags,
        doc: node.doc || null
      }));
    if (tasks.length === 0) return;
    await copyText(t("reviewPrompt") + "\n\n" + JSON.stringify(tasks, null, 2));
  }

  function renderFocus(container, taskData, { filters }) {
    const allReviewIds = new Set(flattenNodes(taskData.roots)
      .filter(({ node }) => !node.isParent && node.computedStatus === "review")
      .map(({ node }) => node.id));
    for (const id of selectedReviewTaskIds) {
      if (!allReviewIds.has(id)) selectedReviewTaskIds.delete(id);
    }
    const items = flattenNodes(taskData.roots)
      .filter(({ node }) => !node.isParent && matchesSelf(node, filters))
      .sort((a, b) => {
        const pa = a.node.priority ? PRIORITY_RANK[a.node.priority] : 9;
        const pb = b.node.priority ? PRIORITY_RANK[b.node.priority] : 9;
        return pa - pb;
      });
    const sections = document.createElement("div");
    sections.className = "focus-sections";
    const groups = [
      { key: "focusDoing", rows: items.filter((it) => it.node.computedStatus === "doing"), canStart: false },
      { key: "focusReady", rows: items.filter((it) => it.node.computedStatus === "todo" && it.node.isReady), canStart: true },
      { key: "focusReview", rows: items.filter((it) => it.node.computedStatus === "review"), canSelectReview: true }
    ];
    for (const group of groups) {
      const card = document.createElement("section");
      card.className = "stage-card focus-section";
      const head = document.createElement("div");
      head.className = "focus-section-head";
      const title = document.createElement("span");
      title.textContent = t(group.key);
      const count = document.createElement("span");
      count.className = "mono";
      count.textContent = String(group.rows.length);
      head.append(title, count);
      card.appendChild(head);

      const body = document.createElement("div");
      body.className = "stage-body";
      if (group.canSelectReview) {
        const toolbar = document.createElement("div");
        toolbar.className = "review-toolbar";
        const selectedCount = document.createElement("span");
        selectedCount.className = "review-selection-count";
        selectedCount.textContent = t("reviewSelectedCount") + ": " + selectedReviewTaskIds.size;
        const selectAll = document.createElement("button");
        selectAll.type = "button";
        selectAll.className = "btn ghost";
        selectAll.textContent = t("reviewSelectAll");
        selectAll.disabled = group.rows.length === 0;
        selectAll.onclick = () => {
          for (const it of group.rows) selectedReviewTaskIds.add(it.node.id);
          renderMain();
        };
        const clearSelection = document.createElement("button");
        clearSelection.type = "button";
        clearSelection.className = "btn ghost";
        clearSelection.textContent = t("reviewClearSelection");
        clearSelection.disabled = selectedReviewTaskIds.size === 0;
        clearSelection.onclick = () => {
          selectedReviewTaskIds.clear();
          renderMain();
        };
        const copyPackage = document.createElement("button");
        copyPackage.type = "button";
        copyPackage.className = "btn primary";
        copyPackage.textContent = t("reviewCopyPackage");
        copyPackage.disabled = selectedReviewTaskIds.size === 0;
        copyPackage.onclick = () => copyReviewPackage(taskData);
        toolbar.append(selectedCount, selectAll, clearSelection, copyPackage);
        body.appendChild(toolbar);
      }
      if (group.rows.length === 0) {
        body.appendChild(emptyMessage(document, t("focusEmpty")));
      } else {
        for (const it of group.rows) {
          const row = createTaskRow(it.node, 0, it.rootTitle);
          if (group.canStart) {
            const actions = row.querySelector(".row-hover-actions");
            const start = document.createElement("button");
            start.type = "button";
            start.className = "btn ghost focus-start-btn";
            start.textContent = t("startTask");
            start.onclick = (e) => {
              e.stopPropagation();
              start.disabled = true;
              startTask(it.node.id, start);
            };
            if (actions) actions.prepend(start);
          }
          if (group.canSelectReview) {
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.className = "focus-review-select";
            checkbox.checked = selectedReviewTaskIds.has(it.node.id);
            checkbox.setAttribute("aria-label", t("reviewSelectTask") + " " + it.node.id);
            checkbox.onclick = (e) => e.stopPropagation();
            checkbox.onchange = () => {
              if (checkbox.checked) selectedReviewTaskIds.add(it.node.id);
              else selectedReviewTaskIds.delete(it.node.id);
              renderMain();
            };
            row.querySelector(".row-left").prepend(checkbox);
          }
          body.appendChild(row);
        }
      }
      card.appendChild(body);
      sections.appendChild(card);
    }
    container.appendChild(sections);
  }

  return renderFocus;
}
