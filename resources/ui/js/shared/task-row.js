import { escapeHtml } from "../base/escape.js";
import { icon } from "../base/icons.js";
import { statusLabel } from "../base/i18n.js";

export function createTaskRowRenderer({
  document, t, getSelection, openTask, addChild, setStatus, openDocument, toggleStatusMenu, toggleTag
}) {
  return function createTaskRow(node, depth, prefixText) {
    const { activeTaskId, highlightTaskId } = getSelection();
    const row = document.createElement("div");
    row.dataset.taskId = node.id;
    const isDim = node.computedStatus === "done" || node.computedStatus === "dropped";
    row.className =
      "task-row" +
      (isDim ? " is-dim" : "") +
      (node.computedStatus === "dropped" ? " is-dropped" : "") +
      (activeTaskId === node.id ? " is-selected" : "") +
      (highlightTaskId === node.id ? " new-highlight" : "");
    row.style.paddingLeft = (18 + depth * 22) + "px";
    row.onclick = () => openTask(node.id);

    const left = document.createElement("div");
    left.className = "row-left";

    const circle = document.createElement("button");
    circle.type = "button";
    circle.className = "circle-btn st-" + node.computedStatus;
    const circleLabel = node.isParent ? t("details") : (node.computedStatus === "done" ? t("markTodo") : t("markDone"));
    circle.setAttribute("aria-label", circleLabel);
    circle.title = circleLabel;
    if (node.computedStatus === "done") circle.innerHTML = '<span class="icon" style="width:12px;height:12px;">' + icon("check") + "</span>";
    else if (node.computedStatus === "blocked") circle.textContent = "!";
    if (!node.isParent) {
      circle.onclick = (e) => {
        e.stopPropagation();
        setStatus(node, node.computedStatus === "done" ? "todo" : "done");
      };
    } else {
      circle.onclick = (e) => { e.stopPropagation(); openTask(node.id); };
    }
    left.appendChild(circle);

    const idSpan = document.createElement("span");
    idSpan.className = "id-chip mono";
    idSpan.textContent = node.id;
    left.appendChild(idSpan);

    const stChip = document.createElement("button");
    stChip.type = "button";
    stChip.className = "status-chip st-" + node.computedStatus;
    stChip.textContent = statusLabel(node.computedStatus, t);
    stChip.onclick = (e) => {
      e.stopPropagation();
      if (node.isParent) openTask(node.id);
      else toggleStatusMenu(node, stChip);
    };
    left.appendChild(stChip);

    if (node.priority) {
      const pr = document.createElement("span");
      pr.className = "prio-chip prio-" + node.priority;
      pr.textContent = node.priority;
      left.appendChild(pr);
    }

    const main = document.createElement("div");
    main.className = "row-main";
    const titleEl = document.createElement("div");
    titleEl.className = "row-title" + (node.isParent ? " is-parent" : "");
    titleEl.textContent = (prefixText ? prefixText + " · " : "") + node.title + (node.isParent ? " (" + node.doneCount + "/" + node.totalCount + ")" : "");
    main.appendChild(titleEl);
    if (node.assignee) {
      const ownerEl = document.createElement("div");
      ownerEl.className = "row-note";
      ownerEl.textContent = t("lblAssignee") + ": " + node.assignee;
      main.appendChild(ownerEl);
    }
    if (node.note) {
      const noteEl = document.createElement("div");
      noteEl.className = "row-note";
      noteEl.textContent = node.note;
      main.appendChild(noteEl);
    }
    left.appendChild(main);

    const right = document.createElement("div");
    right.className = "row-right";

    for (const tg of node.tags || []) {
      const tBtn = document.createElement("span");
      tBtn.className = "tag-chip mono";
      tBtn.textContent = "#" + tg;
      tBtn.onclick = (e) => {
        e.stopPropagation();
        toggleTag(tg);
      };
      right.appendChild(tBtn);
    }

    if (node.doc) {
      const dBtn = document.createElement("button");
      dBtn.type = "button";
      dBtn.className = "doc-chip mono";
      dBtn.title = node.doc;
      dBtn.innerHTML = '<span class="icon" style="width:12px;height:12px;">' + icon("doc") + "</span><span>" + escapeHtml(node.doc) + "</span>";
      dBtn.onclick = (e) => {
        e.stopPropagation();
        openDocument(node.doc, node.id);
      };
      right.appendChild(dBtn);
    }

    const hoverActs = document.createElement("div");
    hoverActs.className = "row-hover-actions";
    const detBtn = document.createElement("button");
    detBtn.type = "button";
    detBtn.className = "btn ghost";
    detBtn.textContent = t("details");
    detBtn.onclick = (e) => { e.stopPropagation(); openTask(node.id); };
    const childBtn = document.createElement("button");
    childBtn.type = "button";
    childBtn.className = "btn ghost";
    childBtn.textContent = t("addChild");
    childBtn.onclick = (e) => { e.stopPropagation(); addChild(node.id); };
    hoverActs.appendChild(detBtn);
    hoverActs.appendChild(childBtn);
    right.appendChild(hoverActs);

    row.appendChild(left);
    row.appendChild(right);
    return row;
  };
}
