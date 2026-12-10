import { escapeHtml } from "../base/escape.js";
import { flattenNodes } from "../model/selectors.js";
import { collectModalTags, dependencyPickerMarkup, linkedDocOptionsMarkup, modalTagPickerMarkup } from "./task-pickers.js";

export function createTaskForms({ document, t, getProject, getWorkspace, openForm, writeActions }) {
  function readAdd(data, form, parent, includeDependencies) {
    return {
      parent, title: data.get("title"), priority: data.get("priority"), tags: collectModalTags(form),
      ...(includeDependencies ? { depends: data.getAll("depends") } : {}),
      doc: data.get("doc"), note: data.get("note")
    };
  }

  function openTask() {
    const previousIds = new Set(flattenNodes(getProject().tasks.roots).map(({ node }) => node.id));
    const stageOptions = getProject().tasks.roots.map((stage) =>
      '<option value="' + escapeHtml(stage.id) + '">' + escapeHtml(stage.id + " · " + stage.title) + "</option>"
    ).join("");
    openForm(
      t("newTask"),
      '<div class="field"><label for="newTaskParent">' + t("taskDestination") + '</label><select class="ctrl" id="newTaskParent" name="parent" required><option value="">' + t("chooseDestination") + '</option><option value="root">' + t("destinationRoot") + '</option>' + stageOptions + '</select></div>' +
      '<div class="field"><label for="newTaskTitle">' + t("lblTitle") + '</label><input class="ctrl" id="newTaskTitle" name="title" required /></div>' +
      '<div class="modal-selector-grid">' +
        '<div class="field"><label for="newTaskPriority">' + t("lblPriority") + '</label><select class="ctrl" id="newTaskPriority" name="priority"><option value="">' + t("none") + '</option><option value="P0">' + t("prioP0") + '</option><option value="P1">' + t("prioP1") + '</option><option value="P2">' + t("prioP2") + '</option></select></div>' +
        linkedDocOptionsMarkup(getProject().docs, t) +
        '<div data-task-dependencies hidden style="grid-column:1 / -1;"></div>' +
        '<div style="grid-column:1 / -1;">' + modalTagPickerMarkup(t) + '</div>' +
      '</div>' +
      '<div class="field"><label for="newTaskNote">' + t("lblNotes") + '</label><input class="ctrl" id="newTaskNote" name="note" /></div>',
      (data, form) => writeActions.addFromForm(readAdd(data, form, data.get("parent"), true), previousIds, true),
      true
    );
    const form = document.getElementById("modalForm");
    const parentSelect = form.querySelector('select[name="parent"]');
    const dependencies = form.querySelector("[data-task-dependencies]");
    const updateDependencies = () => {
      const parent = parentSelect.value;
      const needsDependencies = Boolean(parent && parent !== "root");
      dependencies.hidden = !needsDependencies;
      dependencies.innerHTML = needsDependencies ? dependencyPickerMarkup(parent, getProject().tasks, t) : "";
    };
    parentSelect.addEventListener("change", updateDependencies);
    updateDependencies();
    const { view, filters: { filterTag } } = getWorkspace();
    if (view === "by-tag" && filterTag) {
      const selectedTag = Array.from(form.querySelectorAll("[data-modal-tag-picker] [data-tag]")).find(
        (button) => button.dataset.tag.toLowerCase() === filterTag.toLowerCase()
      );
      if (selectedTag) selectedTag.setAttribute("aria-pressed", "true");
    }
  }

  function openChild(parentId) {
    const previousIds = new Set(flattenNodes(getProject().tasks.roots).map(({ node }) => node.id));
    openForm(
      t("modalAddChild") + " " + parentId,
      '<div class="field"><label>' + t("lblTitle") + '</label><input class="ctrl" name="title" required /></div>' +
      '<div class="modal-selector-grid">' +
        '<div class="field"><label>' + t("lblPriority") + '</label><select class="ctrl" name="priority"><option value="">' + t("none") + '</option><option value="P0">' + t("prioP0") + '</option><option value="P1">' + t("prioP1") + '</option><option value="P2">' + t("prioP2") + '</option></select></div>' +
        linkedDocOptionsMarkup(getProject().docs, t) +
        '<div>' + dependencyPickerMarkup(parentId, getProject().tasks, t) + '</div>' +
        '<div>' + modalTagPickerMarkup(t) + '</div>' +
      '</div>' +
      '<div class="field"><label>' + t("lblNotes") + '</label><input class="ctrl" name="note" /></div>',
      (data, form) => writeActions.addFromForm(readAdd(data, form, parentId, true), previousIds, true),
      true
    );
  }

  function openStage() {
    const previousIds = new Set(flattenNodes(getProject().tasks.roots).map(({ node }) => node.id));
    openForm(
      t("modalAddStage"),
      '<div class="field"><label>' + t("lblTitle") + '</label><input class="ctrl" name="title" required /></div>' +
      '<div class="modal-selector-grid">' +
        '<div class="field"><label>' + t("lblPriority") + '</label><select class="ctrl" name="priority"><option value="">' + t("none") + '</option><option value="P0">' + t("prioP0") + '</option><option value="P1">' + t("prioP1") + '</option><option value="P2">' + t("prioP2") + '</option></select></div>' +
        linkedDocOptionsMarkup(getProject().docs, t) +
        '<div style="grid-column:1 / -1;">' + modalTagPickerMarkup(t) + '</div>' +
      '</div>' +
      '<div class="field"><label>' + t("lblNotes") + '</label><input class="ctrl" name="note" /></div>',
      (data, form) => writeActions.addFromForm(readAdd(data, form, "root", false), previousIds),
      true
    );
  }

  function openSplit(id) {
    openForm(
      t("modalSplit") + " " + id,
      '<div class="field"><label>' + t("splitLabel") + '</label><textarea class="ctrl" name="lines" rows="4" required></textarea></div>',
      (data) => writeActions.splitFromForm(id, String(data.get("lines") || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean))
    );
  }

  return { openStage, openTask, openChild, openSplit };
}
