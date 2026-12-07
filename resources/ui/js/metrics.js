import { icon } from "./base/icons.js";
import { escapeHtml } from "./base/escape.js";
import { selectMetrics } from "./model/selectors.js";

export function renderMetrics(tasks, view, { document, t, openTask }) {
  const grid = document.getElementById("metricsGrid");
  if (!tasks || view === "decisions" || view === "docs") {
    grid.style.display = "none";
    return;
  }
  grid.style.display = "grid";
  const { nextTask, blockedTask } = selectMetrics(tasks);
  const nextValue = nextTask ? escapeHtml(nextTask.id + " · " + nextTask.title) : t("mNoReady");
  const blockedValue = blockedTask ? escapeHtml(blockedTask.id + " · " + blockedTask.title) : t("mNoBlocked");

  grid.innerHTML =
    '<div class="metric-card' + (nextTask ? " clickable" : "") + '" id="mCardNext">' +
      '<div style="min-width:0;flex:1;"><div class="metric-label">' + t("mNext") + '</div>' +
      '<div class="metric-val">' + nextValue + '</div></div>' +
      '<div class="metric-icon teal"><span class="icon">' + icon("focus") + '</span></div>' +
    "</div>" +
    '<div class="metric-card' + (blockedTask ? " clickable" : "") + '" id="mCardBlocked">' +
      '<div style="min-width:0;flex:1;"><div class="metric-label">' + t("mBlocked") + '</div>' +
      '<div class="metric-val">' + blockedValue + '</div></div>' +
      (blockedTask
        ? '<div class="metric-icon" style="color:var(--danger);background:var(--danger-bg);"><span aria-hidden="true">!</span></div>'
        : '<div class="metric-icon teal"><span class="icon" aria-hidden="true">' + icon("check") + '</span></div>') +
    "</div>";

  if (nextTask) document.getElementById("mCardNext").onclick = () => openTask(nextTask.id);
  if (blockedTask) document.getElementById("mCardBlocked").onclick = () => openTask(blockedTask.id);
}
