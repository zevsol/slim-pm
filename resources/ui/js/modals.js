import { mountBefore } from "./shared/dom.js";
import { createTaskForms } from "./modals/task-forms.js";
import { initializeModalTagPicker } from "./modals/task-pickers.js";

const taskTemplate = `
  <dialog id="modal">
    <form method="dialog" id="modalForm">
      <h3 id="modalTitle" style="margin:0 0 10px;font-size:15px;"></h3>
      <div id="modalError" class="form-err" style="margin-bottom:10px;"></div>
      <div id="modalFields"></div>
      <div class="dlg-actions">
        <button type="button" id="modalCancel" class="btn"></button>
        <button type="submit" id="modalConfirm" class="btn primary"></button>
      </div>
    </form>
  </dialog>
`;

export function createTaskModals({ document, t, dialogs, getProject, getWorkspace, writeActions }) {
  let dlg;
  const forms = createTaskForms({ document, t, getProject, getWorkspace, openForm, writeActions });

  function mount(anchor) {
    dlg = mountBefore(anchor, taskTemplate);
    dialogs.mount(dlg);
  }

  function openForm(title, fieldsHtml, onSubmit, wide = false) {
    const errEl = document.getElementById("modalError");
    errEl.classList.remove("show");
    dlg.classList.toggle("wide", wide);
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalFields").innerHTML = fieldsHtml;
    document.getElementById("modalCancel").textContent = t("btnCancel");
    document.getElementById("modalConfirm").textContent = t("btnConfirm");
    const form = document.getElementById("modalForm");
    initializeModalTagPicker(form, getProject().tasks?.allTags);
    form.onsubmit = async (e) => {
      e.preventDefault();
      errEl.classList.remove("show");
      try {
        const pendingTagInput = form.querySelector("[data-modal-new-tag]");
        if (pendingTagInput && pendingTagInput.value.trim()) form.querySelector("[data-modal-add-tag]").click();
        await onSubmit(new FormData(form), form);
        dlg.close();
      } catch (err) {
        errEl.textContent = err && err.message ? err.message : String(err);
        errEl.classList.add("show");
      }
    };
    document.getElementById("modalCancel").onclick = () => dlg.close();
    dialogs.open(dlg, () => {
      const first = dlg.querySelector('input:not([type="hidden"]), textarea, select');
      if (first) first.focus();
    });
  }

  return { mount, isOpen: () => dlg.open, ...forms };
}
