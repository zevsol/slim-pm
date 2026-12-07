import { escapeHtml } from "../base/escape.js";
import { findNodeById, flattenNodes } from "../model/selectors.js";

export function modalTagPickerMarkup(t) {
  return '<div class="field"><label id="modalTagPickerLabel">' + t("tags") + '</label>' +
    '<div class="modal-tag-picker" data-modal-tag-picker role="group" aria-labelledby="modalTagPickerLabel"></div>' +
    '<div class="modal-tag-add"><input class="ctrl" type="text" data-modal-new-tag aria-label="' + t("tagNewPh") + '" placeholder="' + t("tagNewPh") + '" />' +
    '<button class="btn" type="button" data-modal-add-tag>' + t("tagAdd") + '</button></div>' +
    '<div class="modal-hint">' + t("tagSelectHint") + '</div></div>';
}

function renderModalTagChoices(picker, tags) {
  picker.innerHTML = "";
  for (const tag of tags) {
    const button = picker.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "modal-tag-choice mono";
    button.dataset.tag = tag;
    button.textContent = "#" + tag;
    button.setAttribute("aria-pressed", "false");
    button.onclick = () => {
      const active = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(active));
    };
    picker.appendChild(button);
  }
}

export function initializeModalTagPicker(form, allTags) {
  const picker = form.querySelector("[data-modal-tag-picker]");
  if (!picker) return;
  const tags = [...new Set((allTags || []).filter(Boolean))];
  renderModalTagChoices(picker, tags);
  const input = form.querySelector("[data-modal-new-tag]");
  const addBtn = form.querySelector("[data-modal-add-tag]");
  const addTag = () => {
    const clean = input.value.trim().replace(/^#+/, "");
    if (!clean) return;
    let button = Array.from(picker.querySelectorAll("[data-tag]")).find((el) => el.dataset.tag.toLowerCase() === clean.toLowerCase());
    if (!button) {
      const selected = new Set(Array.from(picker.querySelectorAll('[data-tag][aria-pressed="true"]')).map((el) => el.dataset.tag.toLowerCase()));
      tags.push(clean);
      selected.add(clean.toLowerCase());
      renderModalTagChoices(picker, tags);
      for (const choice of picker.querySelectorAll("[data-tag]")) {
        choice.setAttribute("aria-pressed", String(selected.has(choice.dataset.tag.toLowerCase())));
      }
      button = Array.from(picker.querySelectorAll("[data-tag]")).find((el) => el.dataset.tag === clean);
    }
    button.setAttribute("aria-pressed", "true");
    input.value = "";
  };
  addBtn.onclick = addTag;
  input.onkeydown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); addTag(); }
  };
}

export function collectModalTags(form) {
  return Array.from(form.querySelectorAll('[data-modal-tag-picker] [data-tag][aria-pressed="true"]')).map((el) => el.dataset.tag);
}

export function dependencyPickerMarkup(parentId, tasks, t) {
  const ancestors = new Set();
  let parent = findNodeById(tasks, parentId);
  while (parent) {
    ancestors.add(parent.id);
    parent = parent.parent ? findNodeById(tasks, parent.parent) : null;
  }
  const choices = flattenNodes(tasks.roots).filter(({ node }) => !node.isParent && !ancestors.has(node.id));
  const labels = choices.length
    ? choices.map(({ node }) => '<label class="modal-choice"><input type="checkbox" name="depends" value="' + escapeHtml(node.id) + '" /><span><span class="mono">' + escapeHtml(node.id) + '</span> · ' + escapeHtml(node.title) + '</span></label>').join("")
    : '<span class="modal-hint">' + t("noDependencyOptions") + '</span>';
  return '<div class="field"><label>' + t("lblDepends") + '</label><div class="modal-choice-list">' + labels + '</div><div class="modal-hint">' + t("dependsHint") + '</div></div>';
}

export function linkedDocOptionsMarkup(docsMeta, t) {
  const files = (docsMeta && docsMeta.files) || [];
  const decisions = (docsMeta && docsMeta.decisions) || [];
  const fileOptions = files.map((file) => '<option value="' + escapeHtml(file.path || file.name) + '">' + escapeHtml(file.path || file.name) + '</option>').join("");
  const decisionOptions = decisions.map((dec) => '<option value="' + escapeHtml(dec.id) + '">' + escapeHtml(dec.id + " · " + dec.title) + '</option>').join("");
  return '<div class="field"><label for="modalLinkedDoc">' + t("lblDoc") + '</label><select class="ctrl" id="modalLinkedDoc" name="doc"><option value="">' + t("docNone") + '</option>' +
    (fileOptions ? '<optgroup label="' + t("docFiles") + '">' + fileOptions + '</optgroup>' : "") +
    (decisionOptions ? '<optgroup label="' + t("docDecisions") + '">' + decisionOptions + '</optgroup>' : "") +
    '</select></div>';
}
