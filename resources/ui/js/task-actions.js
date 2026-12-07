import { statusLabel } from "./base/i18n.js";

export function createTaskActions({ request, project, loadDocsMeta, getDrawer, revealAdded, invalidateMarkmap, renderAll, toast, t }) {
  async function write(endpoint, payload) {
    const tasks = await request(endpoint, payload);
    project.setTasks(tasks);
    return tasks;
  }

  function refreshAfterWrite({ taskId, drawerMode } = {}) {
    invalidateMarkmap();
    if (drawerMode === "close") {
      const drawer = getDrawer();
      if (drawer.getState().id === taskId) drawer.close(true);
    }
    renderAll();
    if (drawerMode === "preserve" || drawerMode === "reset") {
      const drawer = getDrawer();
      if (drawer.getState().id === taskId) drawer.populate(taskId, drawerMode === "reset");
    }
  }

  function announceStatus(id, status) {
    toast(t("updatedStatus") + " " + id + " → " + statusLabel(status, t));
  }

  async function updateStatus(task, status, resetWhenClean) {
    try {
      await write("/api/set", { id: task.id, status });
      const drawerMode = resetWhenClean && !getDrawer().getState().dirty ? "reset" : "preserve";
      refreshAfterWrite({ taskId: task.id, drawerMode });
      announceStatus(task.id, status);
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function startFromFocus(id, button) {
    try {
      await write("/api/set", { id, status: "doing" });
      refreshAfterWrite();
      announceStatus(id, "doing");
    } catch (err) {
      if (button) button.disabled = false;
      toast(err.message, true);
    }
  }

  async function addFromForm(payload, previousIds, closeDrawer = false) {
    await write("/api/add", payload);
    invalidateMarkmap();
    const drawer = getDrawer();
    if (closeDrawer && drawer.getState().id) drawer.close(true);
    revealAdded(previousIds);
    toast(t(payload.parent === "root" ? "addedStage" : "addedChild"));
  }

  async function saveDrawer(payload) {
    await write("/api/edit", payload);
    refreshAfterWrite();
    getDrawer().populate(payload.id, true);
    toast(t("savedTask") + " " + payload.id);
  }

  async function splitFromForm(id, titles) {
    await write("/api/split", { id, titles });
    refreshAfterWrite();
    getDrawer().populate(id, true);
    toast(t("splitOk") + " " + id);
  }

  async function removeDrawer(id) {
    await write("/api/remove", { id, force: true });
    invalidateMarkmap();
    getDrawer().close(true);
    renderAll();
    toast(t("removedOk") + " " + id);
  }

  async function toggleChecklist(parentId, childId, done) {
    try {
      await write("/api/set", { id: childId, status: done ? "done" : "todo" });
      refreshAfterWrite();
      getDrawer().populate(parentId, false);
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function rebuild() {
    const tasks = await write("/api/build", {});
    await loadDocsMeta();
    refreshAfterWrite();
    return tasks;
  }

  return {
    write, refreshAfterWrite, startFromFocus, addFromForm, saveDrawer,
    setStatus: (task, status) => updateStatus(task, status, true),
    setStatusFromMenu: (task, status) => updateStatus(task, status, false),
    splitFromForm, removeDrawer, toggleChecklist, rebuild
  };
}
