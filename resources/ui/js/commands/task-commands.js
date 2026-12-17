import { DEFAULT_CLI_PREFIX, formatCliCommand, quoteCli } from "../base/cli-text.js";
import { STATUS_KEYS } from "../base/constants.js";
import { statusLabel } from "../base/i18n.js";
import { findNodeById, flattenNodes } from "../model/selectors.js";
import { fillSelectOptions, setTextLabels } from "../shared/dom.js";

const labels = {
  ccAddHeading: "ccTabAdd",
  ccAddHint: "ccAddHint",
  ccAddParentLabel: "ccAddParent",
  ccAddPriorityLabel: "lblPriority",
  ccAddTitleLabel: "lblTitle",
  ccAddDocLabel: "lblDoc",
  ccAddTagsLabel: "tags",
  ccAddNoteLabel: "lblNotes",
  ccAddRun: "ccRunCmd",
  ccSetHeading: "ccTabSet",
  ccSetHint: "ccSetHint",
  ccSetTaskLabel: "ccSelectTaskLbl",
  ccSetStatusLabel: "lblStatus",
  ccSetPriorityLabel: "lblPriority",
  ccSetNoteLabel: "lblNotes",
  ccSetRun: "ccRunCmd",
  ccEditHeading: "ccTabEdit",
  ccEditHint: "ccEditHint",
  ccEditTaskLabel: "ccSelectTaskLbl",
  ccEditTitleLabel: "lblTitle",
  ccEditPriorityLabel: "lblPriority",
  ccEditTagsLabel: "tags",
  ccEditDocLabel: "lblDoc",
  ccEditNoteLabel: "lblNotes",
  ccEditFoldLabel: "foldTitle",
  ccEditRun: "ccRunCmd",
  ccSplitHeading: "ccTabSplit",
  ccSplitHint: "ccSplitHint",
  ccSplitTaskLabel: "ccSelectTaskLbl",
  ccSplitTitlesLabel: "splitLabel",
  ccSplitRun: "ccRunCmd",
  ccRemoveHeading: "ccTabRemove",
  ccRemoveHint: "ccRemoveHint",
  ccRemoveTaskLabel: "ccSelectTaskLbl",
  ccRemoveForceLabel: "ccRemoveForce",
  ccRemoveRun: "btnDelete",
};

export function createTaskCommands({ document, t, getTasks, getCliPrefix = () => DEFAULT_CLI_PREFIX, writeActions, toast, setCommandCenterError }) {
  function renderLabels() {
    setTextLabels(document, labels, t);
    const prioOpts = [
      { value: "", label: t("none") },
      { value: "P0", label: t("prioP0") },
      { value: "P1", label: t("prioP1") },
      { value: "P2", label: t("prioP2") }
    ];
    fillSelectOptions(document.getElementById("ccAddPriority"), prioOpts);
    fillSelectOptions(document.getElementById("ccSetPriority"), [{ value: "__keep__", label: "(" + t("filterAll") + ")" }, ...prioOpts]);
    fillSelectOptions(document.getElementById("ccEditPriority"), prioOpts);
    fillSelectOptions(document.getElementById("ccSetStatus"), STATUS_KEYS.map((k) => ({ value: k, label: statusLabel(k, t) })));
  }

  function refreshData() {
    const tasks = getTasks();
    const items = tasks ? flattenNodes(tasks.roots) : [];
    const allOpts = items.map(({ node }) => ({ value: node.id, label: node.id + " · " + node.title }));
    const leafOpts = items.filter(({ node }) => !node.isParent).map(({ node }) => ({ value: node.id, label: node.id + " · " + node.title }));
    fillSelectOptions(document.getElementById("ccAddParent"), [{ value: "root", label: t("ccRootOption") }, ...allOpts]);
    fillSelectOptions(document.getElementById("ccSetTask"), leafOpts);
    fillSelectOptions(document.getElementById("ccEditTask"), allOpts);
    fillSelectOptions(document.getElementById("ccSplitTask"), leafOpts);
    fillSelectOptions(document.getElementById("ccRemoveTask"), allOpts);
    syncEditDefaults();
  }

  function updatePreview() {
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    const prefix = getCliPrefix();
    const addArgs = [document.getElementById("ccAddParent").value || "root", quoteCli(document.getElementById("ccAddTitle").value || "New Task")];
    if (document.getElementById("ccAddPriority").value) addArgs.push("--priority " + document.getElementById("ccAddPriority").value);
    if (document.getElementById("ccAddTags").value.trim()) addArgs.push("--tags " + quoteCli(document.getElementById("ccAddTags").value.trim()));
    if (document.getElementById("ccAddDoc").value.trim()) addArgs.push("--doc " + quoteCli(document.getElementById("ccAddDoc").value.trim()));
    if (document.getElementById("ccAddNote").value.trim()) addArgs.push("--note " + quoteCli(document.getElementById("ccAddNote").value.trim()));
    setTxt("ccAddCmd", formatCliCommand(prefix, "add", ...addArgs));

    const setArgs = [document.getElementById("ccSetTask").value || "<id>", document.getElementById("ccSetStatus").value || "doing"];
    const setPrio = document.getElementById("ccSetPriority").value;
    if (setPrio && setPrio !== "__keep__") setArgs.push("--priority " + (setPrio || "none"));
    if (document.getElementById("ccSetNote").value.trim()) setArgs.push("--note " + quoteCli(document.getElementById("ccSetNote").value.trim()));
    setTxt("ccSetCmd", formatCliCommand(prefix, "set", ...setArgs));

    const editArgs = [document.getElementById("ccEditTask").value || "<id>"];
    if (document.getElementById("ccEditTitle").value.trim()) editArgs.push("--title " + quoteCli(document.getElementById("ccEditTitle").value.trim()));
    editArgs.push("--priority " + (document.getElementById("ccEditPriority").value || "none"));
    if (document.getElementById("ccEditTags").value.trim()) editArgs.push("--tags " + quoteCli(document.getElementById("ccEditTags").value.trim()));
    if (document.getElementById("ccEditDoc").value.trim()) editArgs.push("--doc " + quoteCli(document.getElementById("ccEditDoc").value.trim()));
    if (document.getElementById("ccEditNote").value.trim()) editArgs.push("--note " + quoteCli(document.getElementById("ccEditNote").value.trim()));
    editArgs.push(document.getElementById("ccEditFold").checked ? "--fold" : "--unfold");
    setTxt("ccEditCmd", formatCliCommand(prefix, "edit", ...editArgs));

    const splitLines = document.getElementById("ccSplitTitles").value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const splitArgs = [document.getElementById("ccSplitTask").value || "<id>", ...(splitLines.length ? splitLines.map(quoteCli) : ['"Sub 1"', '"Sub 2"'])];
    setTxt("ccSplitCmd", formatCliCommand(prefix, "split", ...splitArgs));

    const rmArgs = [document.getElementById("ccRemoveTask").value || "<id>"];
    if (document.getElementById("ccRemoveForce").checked) rmArgs.push("--force");
    setTxt("ccRemoveCmd", formatCliCommand(prefix, "remove", ...rmArgs));
  }

  function syncEditDefaults() {
    const node = findNodeById(getTasks(), document.getElementById("ccEditTask").value);
    if (!node) return;
    document.getElementById("ccEditTitle").value = node.title || "";
    document.getElementById("ccEditPriority").value = node.priority || "";
    document.getElementById("ccEditTags").value = (node.tags || []).join(", ");
    document.getElementById("ccEditDoc").value = node.doc || "";
    document.getElementById("ccEditNote").value = node.note || "";
    document.getElementById("ccEditFold").checked = Boolean(node.fold);
    updatePreview();
  }

  async function runCcAdd() {
    setCommandCenterError("");
    const parent = document.getElementById("ccAddParent").value || "root";
    const title = document.getElementById("ccAddTitle").value.trim();
    const prevIds = new Set(flattenNodes(getTasks().roots).map(({ node }) => node.id));
    try {
      const tasks = await writeActions.write("/api/add", {
        parent,
        title,
        priority: document.getElementById("ccAddPriority").value,
        tags: document.getElementById("ccAddTags").value.split(",").map((s) => s.trim()).filter(Boolean),
        doc: document.getElementById("ccAddDoc").value.trim(),
        note: document.getElementById("ccAddNote").value.trim()
      });
      const added = flattenNodes(tasks.roots).map(({ node }) => node).find((n) => !prevIds.has(n.id));
      document.getElementById("ccAddTitle").value = "";
      document.getElementById("ccAddTags").value = "";
      document.getElementById("ccAddDoc").value = "";
      document.getElementById("ccAddNote").value = "";
      writeActions.refreshAfterWrite();
      document.getElementById("ccAddResult").textContent = added ? added.id + " · " + added.title : t("addedChild");
      toast(parent === "root" ? t("addedStage") : t("addedChild"));
    } catch (err) {
      setCommandCenterError(err.message);
    }
  }

  async function runCcSet() {
    setCommandCenterError("");
    const id = document.getElementById("ccSetTask").value;
    const status = document.getElementById("ccSetStatus").value;
    const payload = { id, status };
    const prio = document.getElementById("ccSetPriority").value;
    if (prio !== "__keep__") payload.priority = prio || "none";
    const note = document.getElementById("ccSetNote").value.trim();
    if (note) payload.note = note;
    try {
      const tasks = await writeActions.write("/api/set", payload);
      writeActions.refreshAfterWrite({ taskId: id, drawerMode: "preserve" });
      document.getElementById("ccSetResult").textContent = id + " → " + statusLabel(status, t) + " (" + tasks.projectDone + "/" + tasks.projectTotal + ")";
      toast(t("updatedStatus") + " " + id + " → " + statusLabel(status, t));
    } catch (err) {
      setCommandCenterError(err.message);
    }
  }

  async function runCcEdit() {
    setCommandCenterError("");
    const id = document.getElementById("ccEditTask").value;
    try {
      await writeActions.write("/api/edit", {
        id,
        title: document.getElementById("ccEditTitle").value,
        priority: document.getElementById("ccEditPriority").value || "none",
        tags: document.getElementById("ccEditTags").value.split(",").map((s) => s.trim()).filter(Boolean),
        doc: document.getElementById("ccEditDoc").value,
        note: document.getElementById("ccEditNote").value,
        fold: document.getElementById("ccEditFold").checked
      });
      writeActions.refreshAfterWrite({ taskId: id, drawerMode: "reset" });
      document.getElementById("ccEditResult").textContent = t("savedTask") + " " + id;
      toast(t("savedTask") + " " + id);
    } catch (err) {
      setCommandCenterError(err.message);
    }
  }

  async function runCcSplit() {
    setCommandCenterError("");
    const id = document.getElementById("ccSplitTask").value;
    const titles = document.getElementById("ccSplitTitles").value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    try {
      await writeActions.write("/api/split", { id, titles });
      document.getElementById("ccSplitTitles").value = "";
      writeActions.refreshAfterWrite({ taskId: id, drawerMode: "reset" });
      document.getElementById("ccSplitResult").textContent = t("splitOk") + " " + id + " (" + titles.length + ")";
      toast(t("splitOk") + " " + id);
    } catch (err) {
      setCommandCenterError(err.message);
    }
  }

  async function runCcRemove() {
    setCommandCenterError("");
    const id = document.getElementById("ccRemoveTask").value;
    const force = document.getElementById("ccRemoveForce").checked;
    try {
      await writeActions.write("/api/remove", { id, force });
      writeActions.refreshAfterWrite({ taskId: id, drawerMode: "close" });
      document.getElementById("ccRemoveResult").textContent = t("removedOk") + " " + id;
      toast(t("removedOk") + " " + id);
    } catch (err) {
      setCommandCenterError(err.message);
    }
  }

  function mount() {
    document.getElementById("ccEditTask").addEventListener("change", syncEditDefaults);
    for (const id of [
      "ccAddParent", "ccAddPriority", "ccAddTitle", "ccAddDoc", "ccAddTags", "ccAddNote",
      "ccSetTask", "ccSetStatus", "ccSetPriority", "ccSetNote",
      "ccEditTitle", "ccEditPriority", "ccEditTags", "ccEditDoc", "ccEditNote", "ccEditFold",
      "ccSplitTask", "ccSplitTitles", "ccRemoveTask", "ccRemoveForce"
    ]) {
      const field = document.getElementById(id);
      field.addEventListener("input", updatePreview);
      field.addEventListener("change", updatePreview);
    }
    document.getElementById("ccAddRun").onclick = runCcAdd;
    document.getElementById("ccSetRun").onclick = runCcSet;
    document.getElementById("ccEditRun").onclick = runCcEdit;
    document.getElementById("ccSplitRun").onclick = runCcSplit;
    document.getElementById("ccRemoveRun").onclick = runCcRemove;
  }

  return { mount, renderLabels, refreshData, updatePreview };
}
