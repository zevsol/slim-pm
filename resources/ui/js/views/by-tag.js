import { statusLabel } from "../base/i18n.js";
import { flattenNodes, matchesSelf } from "../model/selectors.js";
import { emptyMessage } from "../shared/dom.js";

export function renderByTag(container, tasks, { filters }, { document, t, createTaskRow }) {
  const { filterTag } = filters;
  const items = flattenNodes(tasks.roots).filter(({ node }) => !node.isParent && matchesSelf(node, filters));
  const groups = new Map();
  for (const it of items) {
    const tags = it.node.tags && it.node.tags.length > 0 ? it.node.tags : [t("untagged")];
    for (const tg of tags) {
      if (filterTag && tg.toLowerCase() !== filterTag.toLowerCase()) continue;
      if (!groups.has(tg)) groups.set(tg, []);
      groups.get(tg).push(it);
    }
  }
  const names = Array.from(groups.keys()).sort((a, b) => {
    if (a === t("untagged")) return 1;
    if (b === t("untagged")) return -1;
    return a.localeCompare(b);
  });
  if (names.length === 0) {
    container.appendChild(emptyMessage(document, t("emptyTasks")));
    return;
  }
  const flow = document.createElement("div");
  flow.className = "by-tag-grid";
  for (const name of names) {
    const list = groups.get(name);
    const todo = list.filter((x) => x.node.computedStatus === "todo" || x.node.computedStatus === "blocked").length;
    const doing = list.filter((x) => x.node.computedStatus === "doing").length;
    const review = list.filter((x) => x.node.computedStatus === "review").length;
    const done = list.filter((x) => x.node.computedStatus === "done").length;
    const total = todo + doing + review + done;
    const card = document.createElement("div");
    card.className = "stage-card";
    const head = document.createElement("div");
    head.className = "stage-head";
    head.onclick = () => card.classList.toggle("is-collapsed");
    const headLeft = document.createElement("div");
    headLeft.className = "stage-head-left";
    const tag = document.createElement("span");
    tag.className = "id-chip mono";
    tag.textContent = name === t("untagged") ? name : "#" + name;
    headLeft.appendChild(tag);
    const headRight = document.createElement("div");
    headRight.className = "stage-head-right";
    const count = document.createElement("span");
    count.className = "mono";
    count.style.cssText = "font-size:12px;color:var(--secondary);font-weight:600;";
    count.textContent = done + "/" + total;
    headRight.appendChild(count);
    head.append(headLeft, headRight);
    const body = document.createElement("div");
    body.className = "stage-body";
    const summary = document.createElement("div");
    summary.style.cssText = "padding:10px 18px 4px;";
    const progress = document.createElement("div");
    progress.className = "tag-progress";
    progress.setAttribute("role", "img");
    progress.setAttribute("aria-label", t("statusTodo") + " " + todo + ", " + t("statusDoing") + " " + doing + ", " + t("statusReview") + " " + review + ", " + t("statusDone") + " " + done);
    for (const segment of [
      { status: "todo", value: todo },
      { status: "doing", value: doing },
      { status: "review", value: review },
      { status: "done", value: done }
    ]) {
      const el = document.createElement("span");
      el.className = "tag-progress-segment " + segment.status;
      el.style.width = total > 0 ? (segment.value / total * 100) + "%" : "0%";
      el.title = statusLabel(segment.status, t) + ": " + segment.value;
      progress.appendChild(el);
    }
    const legend = document.createElement("div");
    legend.className = "tag-progress-legend";
    for (const item of [
      { status: "todo", value: todo },
      { status: "doing", value: doing },
      { status: "review", value: review },
      { status: "done", value: done }
    ]) {
      const label = document.createElement("span");
      label.textContent = statusLabel(item.status, t) + " " + item.value;
      legend.appendChild(label);
    }
    summary.append(progress, legend);
    body.appendChild(summary);
    for (const it of list) body.appendChild(createTaskRow(it.node, 0, it.rootTitle));
    card.appendChild(head);
    card.appendChild(body);
    flow.appendChild(card);
  }
  container.appendChild(flow);
}
