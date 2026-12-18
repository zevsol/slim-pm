import { DEFAULT_CLI_PREFIX, formatCliCommand, quoteCli } from "../base/cli-text.js";
import { setTextLabels } from "../shared/dom.js";

const labels = {
  ccInstallHeading: "ccInstallHeading",
  ccInstallHint: "ccInstallHint",
  ccScopeLabel: "ccScope",
  ccProjectLabel: "ccProject",
  ccGlobalLabel: "ccGlobal",
  ccTargetsLabel: "ccTargets",
  ccForceLabel: "ccForce",
  ccInstallPreview: "ccPreview",
  ccInstallApply: "ccApply",
  ccBuildHeading: "ccBuildHeading",
  ccBuildHint: "ccBuildHint",
  ccBuildRun: "ccRunBuild",
  ccInitHeading: "ccTabInit",
  ccInitHint: "ccInitHint",
  ccInitProjectLabel: "ccInitProject",
  ccInitForceLabel: "ccInitForce",
  ccUiHeading: "ccTabUi",
  ccUiHint: "ccUiHint",
  ccUiPortLabel: "ccUiPort",
  ccUiLangLabel: "ccUiLang",
};

export function createSetupCommands({ document, t, getProject, getCliPrefix = () => DEFAULT_CLI_PREFIX, origin, request, rebuild, toast, setCommandCenterError }) {
  let previewId = "";
  let previewOptionsKey = "";

  function renderLabels() {
    setTextLabels(document, labels, t);
    updateInstallScope();
  }

  function refreshData() {
    const { tasks, docs } = getProject();
    if (tasks && !document.getElementById("ccInitProject").value) {
      document.getElementById("ccInitProject").value = tasks.project || "My Project";
    }
    const initResult = document.getElementById("ccInitResult");
    if (initResult && docs) {
      initResult.textContent = (docs.tasksFileRel || "docs/project/tasks.json") + "\n" + ((docs.files || []).map((f) => f.path).join("\n"));
    }
    const uiResult = document.getElementById("ccUiResult");
    if (uiResult) uiResult.textContent = origin;
  }

  function updatePreview() {
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    const prefix = getCliPrefix();
    setTxt("ccInstallCmd", buildInstallCliString());
    setTxt("ccBuildCmd", formatCliCommand(prefix, "build"));

    const initArgs = [];
    if (document.getElementById("ccInitProject").value.trim()) initArgs.push("--project " + quoteCli(document.getElementById("ccInitProject").value.trim()));
    if (document.getElementById("ccInitForce").checked) initArgs.push("--force");
    setTxt("ccInitCmd", formatCliCommand(prefix, "init", ...initArgs));

    const uiPort = document.getElementById("ccUiPort").value || "4173";
    const uiLang = document.getElementById("ccUiLang").value || "auto";
    const uiArgs = ["--port " + uiPort];
    if (uiLang !== "auto") uiArgs.push("--lang " + uiLang);
    setTxt("ccUiCmd", formatCliCommand(prefix, "ui", ...uiArgs));
  }

  function updateInstallScope() {
    const globalScope = document.querySelector('input[name="ccScope"]:checked')?.value === "global";
    const cursor = document.querySelector('input[name="ccTarget"][value="cursor"]');
    cursor.disabled = globalScope;
    if (globalScope) cursor.checked = false;
  }

  function installOptions() {
    return {
      targets: Array.from(document.querySelectorAll('input[name="ccTarget"]:checked'), (input) => input.value),
      global: document.querySelector('input[name="ccScope"]:checked')?.value === "global",
      force: document.getElementById("ccForce").checked
    };
  }

  function buildInstallCliString() {
    const opts = installOptions();
    const args = ["--target " + (opts.targets.length > 0 ? opts.targets.join(",") : "auto")];
    if (opts.global) args.push("--global");
    if (opts.force) args.push("--force");
    return formatCliCommand(getCliPrefix(), "install", ...args);
  }

  function clearInstallPreview() {
    previewId = "";
    previewOptionsKey = "";
    document.getElementById("ccInstallApply").disabled = true;
    document.getElementById("ccInstallResult").textContent = "";
  }

  function renderInstallSummary(summary, isPreview = false) {
    const lines = [
      t(isPreview ? "ccInstallPreviewLabel" : "ccInstallReport") + " · " + (summary.scope === "global" ? t("ccGlobal") : t("ccProject")),
      t("ccCreated") + " (" + summary.created.length + "): " + (summary.created.join("\n") || t("none")),
      t("ccUpdated") + " (" + summary.updated.length + "): " + (summary.updated.join("\n") || t("none")),
      t("ccSkipped") + " (" + summary.skipped.length + "): " + (summary.skipped.join("\n") || t("none"))
    ];
    if (summary.warnings.length) lines.push(t("ccWarnings") + ": " + summary.warnings.join("\n"));
    if (isPreview) lines.push(t("ccPreviewPrompt"));
    document.getElementById("ccInstallResult").textContent = lines.join("\n\n");
  }

  async function previewInstall() {
    setCommandCenterError("");
    const options = installOptions();
    if (options.targets.length === 0) {
      setCommandCenterError(t("ccTargets"));
      return;
    }
    clearInstallPreview();
    try {
      const preview = await request("/api/install/preview", options, { mutates: false });
      previewId = preview.previewId;
      previewOptionsKey = JSON.stringify(options);
      renderInstallSummary(preview, true);
      document.getElementById("ccInstallApply").disabled = false;
    } catch (err) {
      setCommandCenterError(err.message);
    }
  }

  async function applyInstall() {
    setCommandCenterError("");
    const options = installOptions();
    if (!previewId || previewOptionsKey !== JSON.stringify(options)) {
      clearInstallPreview();
      setCommandCenterError(t("ccPreviewPrompt"));
      return;
    }
    try {
      const summary = await request("/api/install/apply", { ...options, previewId });
      previewId = "";
      previewOptionsKey = "";
      renderInstallSummary(summary);
      document.getElementById("ccInstallApply").disabled = true;
    } catch (err) {
      clearInstallPreview();
      setCommandCenterError(err.message);
    }
  }

  async function runCommandCenterBuild() {
    setCommandCenterError("");
    const result = document.getElementById("ccBuildResult");
    result.textContent = t("loading");
    try {
      const tasks = await rebuild();
      result.textContent = t("ccBuildProgress") + tasks.projectDone + "/" + tasks.projectTotal;
      toast(t("rebuilt"));
    } catch (err) {
      result.textContent = t("ccBuildError") + err.message;
    }
  }

  function mount() {
    for (const id of ["ccInitProject", "ccInitForce", "ccUiPort", "ccUiLang"]) {
      const field = document.getElementById(id);
      field.addEventListener("input", updatePreview);
      field.addEventListener("change", updatePreview);
    }
    document.getElementById("ccInstallPreview").onclick = previewInstall;
    document.getElementById("ccInstallApply").onclick = applyInstall;
    document.getElementById("ccBuildRun").onclick = runCommandCenterBuild;
    document.querySelectorAll('input[name="ccScope"], input[name="ccTarget"], #ccForce').forEach((input) => {
      input.addEventListener("change", () => {
        updateInstallScope();
        updatePreview();
        clearInstallPreview();
      });
    });
  }

  return { mount, renderLabels, refreshData, updatePreview };
}
