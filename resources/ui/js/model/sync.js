export function createSync({
  project, request, readDocument, getView, getDrawerState, isHidden,
  renderAll, refreshDrawer, invalidateMarkmap, onStatus, onPending, onError, syncErrorMessage
}) {
  let pending = null;
  let inFlight = false;
  let status = "synced";
  let writeVersion = 0;

  function updateStatus(next) {
    status = next;
    onStatus(next);
  }

  function clearPending() {
    pending = null;
    onPending(false);
  }

  function noteWrite() {
    writeVersion++;
    clearPending();
    if (status === "pending") updateStatus("synced");
  }

  function applyPending() {
    if (!pending) return;
    project.applySnapshot({
      ...pending,
      activeDoc: pending.activeDoc || project.snapshot().activeDoc
    });
    clearPending();
    updateStatus("synced");
    renderAll();
    if (getDrawerState().id) refreshDrawer();
  }

  async function refresh(manual = false) {
    if (inFlight || isHidden()) return;
    inFlight = true;
    const versionAtStart = writeVersion;
    updateStatus("syncing");
    try {
      const [tasks, docs] = await Promise.all([request("/api/tasks"), request("/api/docs")]);
      const { docPath, activeDoc } = project.snapshot();
      const nextDoc = getView() === "docs" && docPath ? await readDocument(docPath) : activeDoc;
      if (versionAtStart !== writeVersion) {
        updateStatus("synced");
        return;
      }
      const current = project.snapshot();
      const tasksChanged = JSON.stringify(tasks) !== JSON.stringify(current.tasks);
      const docsChanged = JSON.stringify(docs) !== JSON.stringify(current.docs);
      const docChanged = JSON.stringify(nextDoc) !== JSON.stringify(current.activeDoc);
      const next = { tasks, docs, activeDoc: nextDoc };
      const drawer = getDrawerState();
      if (tasksChanged && drawer.dirty) {
        const alreadyPending = Boolean(pending);
        pending = next;
        onPending(true);
        updateStatus("pending");
        if (!alreadyPending) renderAll();
        return;
      }

      project.applySnapshot(next);
      clearPending();
      updateStatus("synced");
      if (tasksChanged) invalidateMarkmap();
      if (drawer.id && !drawer.dirty && tasksChanged) refreshDrawer();
      if (tasksChanged || docsChanged || docChanged || manual) renderAll();
    } catch (err) {
      updateStatus("error");
      if (manual) onError(err.message || syncErrorMessage());
    } finally {
      inFlight = false;
    }
  }

  function handleConflict(message) {
    onError(message);
    updateStatus("pending");
    void refresh(true);
  }

  function start(document) {
    const refreshVisible = () => { if (!isHidden()) void refresh(); };
    const interval = setInterval(refreshVisible, 5000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }

  return {
    refresh, applyPending, noteWrite, handleConflict, start,
    getStatus() { return status; },
    hasPending() { return Boolean(pending); }
  };
}
