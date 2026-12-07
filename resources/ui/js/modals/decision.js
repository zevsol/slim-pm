import { flattenNodes } from "../model/selectors.js";
import { mountBefore, setTextLabels } from "../shared/dom.js";

const decisionTemplate = `
  <dialog id="decisionDialog" class="wide">
    <form method="dialog" id="decisionForm">
      <div class="cc-dialog-head">
        <h2 id="ccDecisionHeading">Add decision</h2>
        <button id="decisionDialogClose" class="btn icon-only" type="button" aria-label="Close">×</button>
      </div>
      <p id="ccDecisionHint" class="cc-hint"></p>
      <div id="decisionError" class="form-err" role="alert" style="margin-bottom:10px;"></div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <div class="field"><label id="ccDecisionTitleLabel" for="ccDecisionTitle"></label><input id="ccDecisionTitle" class="ctrl" maxlength="180" /></div>
        <div class="field"><label id="ccDecisionTextLabel" for="ccDecisionText"></label><textarea id="ccDecisionText" class="ctrl cc-textarea"></textarea></div>
        <div class="field"><label id="ccDecisionReasonLabel" for="ccDecisionReason"></label><textarea id="ccDecisionReason" class="ctrl cc-textarea"></textarea></div>
        <div class="field"><label id="ccDecisionApproverLabel" for="ccDecisionApprover"></label><input id="ccDecisionApprover" class="ctrl" maxlength="80" /><div id="ccApproverChips" class="chip-row" style="margin-top:4px;"></div></div>
        <div class="field"><label id="ccDecisionTasksLabel"></label><div id="ccDecisionTasks" class="modal-choice-list"></div></div>
      </div>
      <div class="cc-actions"><button id="ccDecisionPreview" class="btn" type="button"></button><button id="ccDecisionApply" class="btn primary" type="button" disabled></button></div>
      <pre id="ccDecisionResult" class="cc-result" aria-live="polite"></pre>
    </form>
  </dialog>
`;

const labels = {
  "ccDecisionHeading": "ccDecisionHeading",
  "ccDecisionHint": "ccDecisionHint",
  "ccDecisionTitleLabel": "ccDecisionTitle",
  "ccDecisionTextLabel": "ccDecisionText",
  "ccDecisionReasonLabel": "ccDecisionReason",
  "ccDecisionApproverLabel": "ccDecisionApprover",
  "ccDecisionTasksLabel": "ccLinkedTasks",
  "ccDecisionPreview": "ccPreviewDecision",
  "ccDecisionApply": "ccAppendDecision"
};

export function createDecisionDialog({ document, t, dialogs, getTasks, request, toast, onSaved }) {
  let dialog;
  let previewId = "";

  function render() {
    setTextLabels(document, labels, t);
    document.getElementById("decisionDialogClose").setAttribute("aria-label", t("btnCancel"));
    document.getElementById("ccDecisionApprover").placeholder = t("ccDecisionApproverPh");
    const chipsEl = document.getElementById("ccApproverChips");
    if (chipsEl) {
      chipsEl.replaceChildren();
      for (const preset of ["Human", "Codex", "Claude", "Cursor", "Antigravity"]) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn";
        b.textContent = preset;
        b.onclick = () => {
          document.getElementById("ccDecisionApprover").value = preset;
          clearDecisionPreview();
        };
        chipsEl.appendChild(b);
      }
    }
    renderLinkedTasks();
  }

  function renderLinkedTasks() {
    const container = document.getElementById("ccDecisionTasks");
    const selected = new Set(Array.from(container.querySelectorAll('input[name="ccDecisionTask"]:checked'), (el) => el.value));
    container.replaceChildren();
    const tasks = getTasks();
    const items = tasks ? flattenNodes(tasks.roots) : [];
    if (items.length === 0) {
      const hint = document.createElement("span");
      hint.className = "modal-hint";
      hint.textContent = t("emptyTasks");
      container.appendChild(hint);
    } else {
      for (const item of items) {
        const lbl = document.createElement("label");
        lbl.className = "modal-choice";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.name = "ccDecisionTask";
        cb.value = item.node.id;
        cb.checked = selected.has(item.node.id);
        cb.onchange = clearDecisionPreview;
        const text = document.createElement("span");
        const idSpan = document.createElement("span");
        idSpan.className = "mono";
        idSpan.textContent = item.node.id;
        text.append(idSpan, document.createTextNode(" · " + item.node.title));
        lbl.append(cb, text);
        container.appendChild(lbl);
      }
    }
  }

  function setDecisionError(message) {
    const el = document.getElementById("decisionError");
    el.textContent = message || "";
    el.classList.toggle("show", Boolean(message));
  }

  function decisionOptions() {
    return {
      title: document.getElementById("ccDecisionTitle").value,
      decision: document.getElementById("ccDecisionText").value,
      reason: document.getElementById("ccDecisionReason").value,
      approvedBy: document.getElementById("ccDecisionApprover").value,
      linkedTasks: Array.from(document.querySelectorAll('#ccDecisionTasks input[name="ccDecisionTask"]:checked'), (el) => el.value).filter(Boolean)
    };
  }

  function clearDecisionPreview() {
    previewId = "";
    document.getElementById("ccDecisionApply").disabled = true;
    document.getElementById("ccDecisionResult").textContent = "";
  }

  async function previewDecision() {
    setDecisionError("");
    clearDecisionPreview();
    try {
      const preview = await request("/api/decision/preview", decisionOptions(), { mutates: false });
      previewId = preview.previewId;
      document.getElementById("ccDecisionResult").textContent = preview.markdown;
      document.getElementById("ccDecisionApply").disabled = false;
    } catch (err) {
      setDecisionError(err.message);
    }
  }

  async function appendDecision() {
    setDecisionError("");
    if (!previewId) return;
    try {
      const result = await request("/api/decision", { previewId });
      previewId = "";
      document.getElementById("ccDecisionApply").disabled = true;
      document.getElementById("ccDecisionResult").textContent = result.markdown;
      document.getElementById("ccDecisionTitle").value = "";
      document.getElementById("ccDecisionText").value = "";
      document.getElementById("ccDecisionReason").value = "";
      document.getElementById("ccDecisionApprover").value = "";
      document.querySelectorAll('#ccDecisionTasks input[name="ccDecisionTask"]:checked').forEach((el) => { el.checked = false; });
      await onSaved(result.entry.id);
      dialog.close();
      toast(t("ccDecisionSaved") + result.entry.id);
    } catch (err) {
      clearDecisionPreview();
      setDecisionError(err.message);
    }
  }

  function mount(anchor) {
    dialog = mountBefore(anchor, decisionTemplate);
    dialogs.mount(dialog);
    document.getElementById("decisionDialogClose").onclick = () => dialog.close();
    document.getElementById("ccDecisionPreview").onclick = previewDecision;
    document.getElementById("ccDecisionApply").onclick = appendDecision;
    ["ccDecisionTitle", "ccDecisionText", "ccDecisionReason", "ccDecisionApprover"].forEach((id) => {
      document.getElementById(id).addEventListener("input", clearDecisionPreview);
      document.getElementById(id).addEventListener("change", clearDecisionPreview);
    });
  }

  function open() {
    setDecisionError("");
    renderLinkedTasks();
    dialogs.open(dialog, () => document.getElementById("ccDecisionTitle").focus());
  }

  return { mount, render, open };
}
