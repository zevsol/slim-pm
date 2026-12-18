import { DEFAULT_CLI_PREFIX, formatCliCommand, quoteCli } from "../base/cli-text.js";
import { STATUS_KEYS } from "../base/constants.js";
import { statusLabel } from "../base/i18n.js";
import { flattenNodes } from "../model/selectors.js";
import { fillSelectOptions, setTextLabels } from "../shared/dom.js";

const labels = {
  ccListHeading: "ccTabList",
  ccListHint: "ccListHint",
  ccListStatusLabel: "statusFilterLbl",
  ccListPriorityLabel: "prioFilterLbl",
  ccListTagLabel: "tags",
  ccListSearchLabel: "searchPh",
  ccListApply: "ccApplyList",
  ccNextHeading: "ccNextHeading",
  ccNextHint: "ccNextHint",
  ccNextGenerate: "ccGeneratePrompt",
  ccNextCopy: "ccCopyPrompt",
};

export function createQueryCommands({ document, t, getTasks, getLanguage, getCliPrefix = () => DEFAULT_CLI_PREFIX, request, applyList, closeDialog, copyText, setCommandCenterError }) {
  function renderLabels() {
    setTextLabels(document, labels, t);
    document.getElementById("ccNextPrompt").setAttribute("aria-label", t("ccGeneratePrompt"));
    fillSelectOptions(document.getElementById("ccListStatus"), [{ value: "all", label: t("filterAll") }, ...STATUS_KEYS.map((k) => ({ value: k, label: statusLabel(k, t) }))]);
    fillSelectOptions(document.getElementById("ccListPriority"), [{ value: "all", label: t("filterAll") }, { value: "P0", label: "P0" }, { value: "P1", label: "P1" }, { value: "P2", label: "P2" }]);
  }

  function refreshData() {
    const tags = getTasks()?.allTags || [];
    fillSelectOptions(document.getElementById("ccListTag"), [
      { value: "", label: t("filterAll") }, ...tags.map((tag) => ({ value: tag, label: "#" + tag }))
    ]);
    updateListPreview();
  }

  function updatePreview() {
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    const prefix = getCliPrefix();
    const listArgs = [];
    if (document.getElementById("ccListStatus").value !== "all") listArgs.push(document.getElementById("ccListStatus").value);
    if (document.getElementById("ccListPriority").value !== "all") listArgs.push("--priority " + document.getElementById("ccListPriority").value);
    if (document.getElementById("ccListTag").value) listArgs.push("--tag " + quoteCli(document.getElementById("ccListTag").value));
    if (document.getElementById("ccListSearch").value.trim()) listArgs.push("--search " + quoteCli(document.getElementById("ccListSearch").value.trim()));
    setTxt("ccListCmd", formatCliCommand(prefix, "list", ...listArgs));
    setTxt("ccNextCmd", formatCliCommand(prefix, "next", "--json"));
  }

  function updateListPreview() {
    const tasks = getTasks();
    const out = document.getElementById("ccListResult");
    if (!out || !tasks) return;
    const st = document.getElementById("ccListStatus").value;
    const pr = document.getElementById("ccListPriority").value;
    const tg = document.getElementById("ccListTag").value.toLowerCase();
    const q = document.getElementById("ccListSearch").value.trim().toLowerCase();
    const matches = flattenNodes(tasks.roots)
      .filter(({ node }) => {
        if (st !== "all" && node.computedStatus !== st) return false;
        if (pr !== "all" && node.priority !== pr) return false;
        if (tg && !(node.tags || []).some((x) => x.toLowerCase() === tg)) return false;
        if (q) {
          const hay = [node.id, node.title, node.note, node.doc, node.assignee, ...(node.tags || [])].join(" ").toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map(({ node }) => node.id + " [" + statusLabel(node.computedStatus, t) + (node.priority ? " · " + node.priority : "") + "] " + node.title);
    out.textContent = matches.length > 0 ? matches.join("\n") : t("emptyTasks");
  }

  async function generateNextPrompt() {
    setCommandCenterError("");
    const area = document.getElementById("ccNextPrompt");
    const copyButton = document.getElementById("ccNextCopy");
    copyButton.disabled = true;
    try {
      const payload = await request("/api/next");
      const task = payload.next;
      if (!task) {
        area.value = t("ccNoReady");
        return;
      }
      const tags = task.tags && task.tags.length ? task.tags.map((tag) => "#" + tag).join(", ") : "";
      const deps = task.dependsOn && task.dependsOn.length ? task.dependsOn.join(", ") : "";
      const fields = getLanguage() === "zh"
        ? [
            "请围绕当前代码库完成下面这个可执行任务，先检查已有改动，再实现并验证。",
            "任务：" + task.id + " · " + task.title,
            "状态：" + statusLabel(task.status, t),
            "优先级：" + (task.priority || t("none")),
            "项目进度：" + payload.progress,
            deps ? "前置依赖：" + deps : "",
            tags ? "标签：" + tags : "",
            task.doc ? "关联文档：" + task.doc : "",
            task.note ? "备注：" + task.note : "",
            "验证通过后请将任务状态设为 review 等待人工审查（除非明确授权，不要直接设为 done）。"
          ]
        : [
            "Implement the executable task below. Inspect existing work first, then make the change and verify it.",
            "Task: " + task.id + " · " + task.title,
            "Status: " + statusLabel(task.status, t),
            "Priority: " + (task.priority || t("none")),
            "Project progress: " + payload.progress,
            deps ? "Dependencies: " + deps : "",
            tags ? "Tags: " + tags : "",
            task.doc ? "Linked document: " + task.doc : "",
            task.note ? "Notes: " + task.note : "",
            "After verification passes, set the task status to review for human review (do not mark it done unless explicitly authorized)."
          ];
      area.value = fields.filter(Boolean).join("\n");
      copyButton.disabled = false;
    } catch (err) {
      setCommandCenterError(err.message);
    }
  }

  function mount() {
    for (const id of ["ccListStatus", "ccListPriority", "ccListTag", "ccListSearch"]) {
      const field = document.getElementById(id);
      const update = () => { updatePreview(); updateListPreview(); };
      field.addEventListener("input", update);
      field.addEventListener("change", update);
    }
    document.getElementById("ccListApply").onclick = () => applyList({
      filterStatus: document.getElementById("ccListStatus").value || "all",
      filterPriority: document.getElementById("ccListPriority").value || "all",
      filterTag: document.getElementById("ccListTag").value || "",
      searchQuery: document.getElementById("ccListSearch").value.trim()
    }, closeDialog);
    document.getElementById("ccNextGenerate").onclick = generateNextPrompt;
    document.getElementById("ccNextCopy").onclick = () => copyText(document.getElementById("ccNextPrompt").value);
  }

  function selectTab(tab) {
    if (tab === "next" && !document.getElementById("ccNextPrompt").value.trim()) void generateNextPrompt();
  }

  return { mount, renderLabels, refreshData, updatePreview, selectTab };
}
