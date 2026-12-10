import { escapeHtml } from "../base/escape.js";
import { icon } from "../base/icons.js";

export function createStageCard(root, {
  document, t, collapsed, compact, matchesChild, createTaskRow, toggleStage, openTask, addChild
}) {
  const card = document.createElement("div");
  card.className = "stage-card" + (collapsed ? " is-collapsed" : "") + (compact ? " compact-tree" : "");

  const head = document.createElement("div");
  head.className = "stage-head";
  head.onclick = () => toggleStage(root);

  const left = document.createElement("div");
  left.className = "stage-head-left";
  const chev = document.createElement("button");
  chev.type = "button";
  chev.className = "chev-btn";
  chev.innerHTML = '<span class="icon">' + icon(collapsed ? "chevRight" : "chevDown") + "</span>";
  chev.onclick = (e) => { e.stopPropagation(); toggleStage(root); };
  left.appendChild(chev);

  const idChip = document.createElement("span");
  idChip.className = "id-chip mono";
  idChip.textContent = root.id;
  left.appendChild(idChip);

  const title = document.createElement("h2");
  title.className = "stage-title";
  title.textContent = root.title;
  left.appendChild(title);

  if (root.computedStatus === "doing") {
    const pill = document.createElement("span");
    pill.className = "active-pill";
    pill.textContent = t("activeMilestone");
    left.appendChild(pill);
  }

  const right = document.createElement("div");
  right.className = "stage-head-right";
  const pct = root.totalCount > 0 ? Math.round((root.doneCount / root.totalCount) * 100) : 0;
  const progress = escapeHtml(root.doneCount + "/" + root.totalCount + " · " + pct + "%");
  right.innerHTML =
    '<div class="mini-track"><div class="mini-fill" style="width:' + pct + '%"></div></div>' +
    '<span class="mono" style="font-size:12px;color:var(--secondary);font-weight:600;">' + progress + "</span>";

  const detStageBtn = document.createElement("button");
  detStageBtn.type = "button";
  detStageBtn.className = "btn ghost";
  detStageBtn.textContent = t("details");
  detStageBtn.onclick = (e) => { e.stopPropagation(); openTask(root.id); };
  right.appendChild(detStageBtn);

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "btn ghost";
  addBtn.style.color = "var(--primary)";
  addBtn.innerHTML = '<span class="icon" style="width:14px;height:14px;">' + icon("plus") + "</span><span>" + t("addTask") + "</span>";
  addBtn.onclick = (e) => { e.stopPropagation(); addChild(root.id); };
  right.appendChild(addBtn);

  head.appendChild(left);
  head.appendChild(right);
  card.appendChild(head);

  const body = document.createElement("div");
  body.className = "stage-body";
  function walk(node, depth) {
    for (const c of node.children) {
      if (!matchesChild(c)) continue;
      body.appendChild(createTaskRow(c, depth));
      walk(c, depth + 1);
    }
  }
  if (root.children.length > 0) walk(root, 0);
  else body.appendChild(createTaskRow(root, 0));

  card.appendChild(body);
  return card;
}
