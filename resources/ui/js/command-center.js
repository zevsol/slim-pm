import { CLI_PREFIX_OPTIONS, DEFAULT_CLI_PREFIX, normalizeCliPrefix } from "./base/cli-text.js";
import { fillSelectOptions, mountBefore, setTextLabels } from "./shared/dom.js";
import { commandCenterTemplate } from "./commands/template.js";
import { createTaskCommands } from "./commands/task-commands.js";
import { createQueryCommands } from "./commands/query-commands.js";
import { createSetupCommands } from "./commands/setup-commands.js";

const labels = {
  "ccTitle": "commandCenter",
  "ccPrefixLabel": "ccPrefixLabel",
  "ccPrefixHint": "ccPrefixHint",
  "ccGroupTask": "ccGroupTask",
  "ccGroupQuery": "ccGroupQuery",
  "ccGroupSetup": "ccGroupSetup",
  "ccTabAddLabel": "ccTabAdd",
  "ccTabSetLabel": "ccTabSet",
  "ccTabEditLabel": "ccTabEdit",
  "ccTabSplitLabel": "ccTabSplit",
  "ccTabRemoveLabel": "ccTabRemove",
  "ccTabInstallLabel": "ccTabInstall",
  "ccTabNextLabel": "ccTabNext",
  "ccTabListLabel": "ccTabList",
  "ccTabBuildLabel": "ccTabBuild",
  "ccTabInitLabel": "ccTabInit",
  "ccTabUiLabel": "ccTabUi"
};

export function createCommandCenter({
  document, origin, t, dialogs, getProject, getLanguage, defaultCliPrefix, request, writeActions, applyList, copyText, toast
}) {
  let activeCommandTab = "add";
  let cliPrefix = normalizeCliPrefix(defaultCliPrefix);
  let dialog;
  const getTasks = () => getProject().tasks;
  const getCliPrefix = () => cliPrefix;
  const closeDialog = () => dialog.close();
  const taskCommands = createTaskCommands({ document, t, getTasks, getCliPrefix, writeActions, toast, setCommandCenterError });
  const queryCommands = createQueryCommands({
    document, t, getTasks, getLanguage, getCliPrefix, request, applyList, closeDialog, copyText, setCommandCenterError
  });
  const setupCommands = createSetupCommands({
    document, t, getProject, getCliPrefix, origin, request, rebuild: writeActions.rebuild, toast, setCommandCenterError
  });
  const groups = [taskCommands, queryCommands, setupCommands];

  function setCommandCenterError(message) {
    const el = document.getElementById("ccError");
    el.textContent = message || "";
    el.classList.toggle("show", Boolean(message));
  }

  function refreshData() {
    for (const group of groups) group.refreshData();
  }

  function updatePreviews() {
    for (const group of groups) group.updatePreview();
  }

  function render() {
    setTextLabels(document, labels, t);
    const prefixSelect = document.getElementById("ccCliPrefix");
    if (prefixSelect) {
      fillSelectOptions(prefixSelect, CLI_PREFIX_OPTIONS.map((opt) => ({ value: opt.value, label: t(opt.labelKey) })));
      prefixSelect.value = cliPrefix;
    }
    document.getElementById("ccSearchInput").placeholder = t("ccSearchPh");
    document.getElementById("ccClose").setAttribute("aria-label", t("ccClose"));
    for (const button of dialog.querySelectorAll("[data-cc-copy-cmd]")) button.textContent = t("ccCopyCmd");
    for (const group of groups) group.renderLabels();
    refreshData();
    updatePreviews();
  }

  function filterCommandPalette(query) {
    const q = String(query || "").trim().toLowerCase();
    const tabs = Array.from(dialog.querySelectorAll("[data-cc-tab]"));
    for (const btn of tabs) {
      const text = (btn.getAttribute("data-cc-tab") + " " + btn.textContent).toLowerCase();
      btn.style.display = !q || text.includes(q) ? "" : "none";
    }
    const activeBtn = tabs.find((b) => b.getAttribute("data-cc-tab") === activeCommandTab);
    if (activeBtn && activeBtn.style.display === "none") {
      const firstVisible = tabs.find((b) => b.style.display !== "none");
      if (firstVisible) selectCommandTab(firstVisible.getAttribute("data-cc-tab"));
    }
  }

  function selectCommandTab(tab) {
    activeCommandTab = tab || "add";
    setCommandCenterError("");
    dialog.querySelectorAll("[data-cc-tab]").forEach((btn) => {
      const isActive = btn.getAttribute("data-cc-tab") === activeCommandTab;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });
    dialog.querySelectorAll("[data-cc-panel]").forEach((panel) => {
      panel.classList.toggle("active", panel.getAttribute("data-cc-panel") === activeCommandTab);
    });
    updatePreviews();
    queryCommands.selectTab(activeCommandTab);
  }

  function mount(anchor) {
    dialog = mountBefore(anchor, commandCenterTemplate);
    dialogs.mount(dialog);
    document.getElementById("ccClose").onclick = closeDialog;
    const prefixSelect = document.getElementById("ccCliPrefix");
    if (prefixSelect) {
      prefixSelect.addEventListener("change", (e) => {
        cliPrefix = normalizeCliPrefix(e.target.value);
        updatePreviews();
      });
    }
    for (const button of dialog.querySelectorAll("[data-cc-tab]")) {
      button.onclick = () => selectCommandTab(button.dataset.ccTab);
    }
    for (const button of dialog.querySelectorAll("[data-cc-copy-cmd]")) {
      button.onclick = () => {
        const code = document.getElementById(button.dataset.ccCopyCmd);
        if (code) copyText(code.textContent);
      };
    }
    document.getElementById("ccSearchInput").addEventListener("input", (e) => filterCommandPalette(e.target.value));
    document.getElementById("ccSearchInput").addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const visible = Array.from(dialog.querySelectorAll("[data-cc-tab]")).filter((b) => b.style.display !== "none");
      if (visible.length === 0) return;
      const idx = visible.findIndex((b) => b.getAttribute("data-cc-tab") === activeCommandTab);
      const nextIdx = e.key === "ArrowDown" ? (idx + 1) % visible.length : (idx - 1 + visible.length) % visible.length;
      selectCommandTab(visible[nextIdx].getAttribute("data-cc-tab"));
    });
    for (const group of groups) group.mount();
  }

  function open(tab = activeCommandTab) {
    setCommandCenterError("");
    const search = document.getElementById("ccSearchInput");
    search.value = "";
    filterCommandPalette("");
    refreshData();
    selectCommandTab(tab);
    dialogs.open(dialog, () => search.focus());
  }

  return { mount, render, refreshData, open };
}
