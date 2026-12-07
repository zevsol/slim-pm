import { icon } from "./base/icons.js";
import { findNodeById } from "./model/selectors.js";
import { mountBefore, setTextLabels } from "./shared/dom.js";
import { createDrawerForm } from "./drawer/form.js";
import { drawerTemplate } from "./drawer/template.js";

export function createDrawer({ document, t, getTasks, writeActions, actions, copyText, renderAll, applyPending, renderPending }) {
  let activeId = null;
  let dirty = false;
  let pendingAction = null;
  let element;

  const lookup = (id) => findNodeById(getTasks(), id);
  const byId = (id) => document.getElementById(id);
  const fields = createDrawerForm({
    document, t, getTasks, onDirty: () => setDirty(true),
    toggleChecklist: (parentId, childId, done) => writeActions.toggleChecklist(parentId, childId, done)
  });

  function hideUnsavedBar() {
    pendingAction = null;
    byId("unsavedBar").classList.remove("open");
  }

  function setDirty(flag) {
    dirty = flag;
    const status = byId("saveStateText");
    status.textContent = t(flag ? "unsaved" : "saved");
    status.style.color = flag ? "var(--p1-fg)" : "var(--secondary)";
    if (!flag) {
      hideUnsavedBar();
      renderPending(false);
    }
  }

  function guard(action) {
    if (activeId && dirty) {
      pendingAction = action;
      setTextLabels(document, {
        unsavedBarText: "unsavedPrompt", unsavedCancelBtn: "btnCancel",
        unsavedDiscardBtn: "discardChanges", unsavedSaveBtn: "saveAndContinue"
      }, t);
      byId("unsavedBar").classList.add("open");
      return false;
    }
    hideUnsavedBar();
    return action();
  }

  function populate(id, resetDirty = true) {
    const node = lookup(id);
    if (!node) return;
    const preserveEdits = !resetDirty && dirty;
    fields.populate(node, preserveEdits);
    if (preserveEdits || resetDirty) setDirty(preserveEdits);
  }

  function open(id, sourceView) {
    if (!lookup(id)) return;
    if (activeId === id) {
      hideUnsavedBar();
      if (sourceView) {
        actions.setReturnLocation({ view: sourceView, taskId: null });
        renderAll();
      }
      return;
    }
    return guard(() => {
      if (sourceView) actions.setReturnLocation({ view: sourceView, taskId: null });
      if (!lookup(id)) return;
      activeId = id;
      populate(id);
      document.body.classList.add("drawer-open");
      element.classList.add("open");
      element.setAttribute("aria-hidden", "false");
      renderAll();
    });
  }

  function close(force = false) {
    if (!force && activeId && dirty) return guard(() => close(true));
    setDirty(false);
    activeId = null;
    document.body.classList.remove("drawer-open");
    element.classList.remove("open");
    element.setAttribute("aria-hidden", "true");
    renderAll();
  }

  function refresh() {
    if (!activeId) return;
    if (lookup(activeId)) populate(activeId);
    else close(true);
  }

  function showError(err) {
    const error = byId("drawerError");
    error.textContent = err?.message || String(err);
    error.classList.add("show");
  }

  async function save() {
    if (!byId("drawerForm").reportValidity()) return false;
    const node = lookup(activeId);
    if (!node) return false;
    byId("drawerError").classList.remove("show");
    try {
      await writeActions.saveDrawer(fields.readPayload(node));
      return true;
    } catch (err) {
      showError(err);
      return false;
    }
  }

  function copyTaskContext() {
    const node = lookup(activeId);
    if (!node) return;
    copyText([
      "Task: " + node.id + " — " + node.title,
      "Status: " + node.computedStatus + (node.priority ? " | Priority: " + node.priority : ""),
      node.tags?.length ? "Tags: " + node.tags.map((tag) => "#" + tag).join(", ") : "",
      node.doc ? "Linked Doc: " + node.doc : "",
      node.dependsOn?.length ? "Depends On: " + node.dependsOn.join(", ") : "",
      node.note ? "Note: " + node.note : ""
    ].filter(Boolean).join("\n"));
  }

  function mount(anchor) {
    element = mountBefore(anchor, drawerTemplate);
    fields.bind();
    for (const [id, glyph] of Object.entries({
      copyPromptBtn: "spark", copyIdBtn: "copy", closeDrawerBtn: "close", dDocOpenBtn: "open", dDeleteBtn: "trash"
    })) {
      byId(id).innerHTML = '<span class="icon">' + icon(glyph) + '</span>';
    }
    byId("copyIdBtn").onclick = () => { if (activeId) copyText(activeId); };
    byId("copyPromptBtn").onclick = copyTaskContext;
    byId("closeDrawerBtn").onclick = () => close();
    byId("dDocOpenBtn").onclick = () => {
      const reference = byId("dDoc").value.trim();
      if (reference) actions.openDocument(reference);
    };
    byId("dAddChildBtn").onclick = () => {
      if (!activeId) return;
      const parentId = activeId;
      guard(() => actions.addChild(parentId));
    };
    byId("dSplitBtn").onclick = () => {
      const node = lookup(activeId);
      if (node && !node.isParent) actions.split(node.id);
    };
    byId("dDeleteBtn").onclick = () => {
      const node = lookup(activeId);
      if (!node) return;
      byId("deleteBarText").textContent = t(node.isParent ? "delConfirmParent" : "delConfirmLeaf");
      byId("deleteBar").classList.add("open");
    };
    byId("deleteCancelBtn").onclick = () => byId("deleteBar").classList.remove("open");
    byId("deleteConfirmBtn").onclick = async () => {
      if (!activeId) return;
      try { await writeActions.removeDrawer(activeId); } catch (err) { showError(err); }
    };
    byId("drawerForm").onsubmit = (event) => {
      event.preventDefault();
      return save();
    };
    byId("unsavedCancelBtn").onclick = hideUnsavedBar;
    byId("unsavedDiscardBtn").onclick = () => {
      const next = pendingAction;
      setDirty(false);
      applyPending();
      return next?.();
    };
    byId("unsavedSaveBtn").onclick = async () => {
      const next = pendingAction;
      if (!await save()) return;
      hideUnsavedBar();
      return next?.();
    };
  }

  return { mount, open, close, guard, populate, refresh, save, getState: () => ({ id: activeId, dirty }) };
}
