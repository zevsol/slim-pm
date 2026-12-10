export function createProject() {
  let tasks = null;
  let docs = null;
  let docPath = "";
  let activeDoc = null;

  function snapshot() {
    return { tasks, docs, docPath, activeDoc };
  }

  function applySnapshot(next) {
    tasks = next.tasks;
    docs = next.docs;
    activeDoc = next.activeDoc;
  }

  function setTasks(nextTasks) {
    tasks = nextTasks;
  }

  return {
    snapshot,
    applySnapshot,
    setTasks,
    setDocs(data) { docs = data; },
    setDocumentPath(path) { docPath = path; },
    setDocument(data) { activeDoc = data; },
    getTaskVersion() { return tasks?.updatedAt; }
  };
}

export function createProjectLoader({ project, request, readDocument }) {
  async function openDocument(path) {
    project.setDocumentPath(path);
    project.setDocument(await readDocument(path));
  }

  async function loadDocsMeta() {
    try {
      const docs = await request("/api/docs");
      project.setDocs(docs);
      if (!project.snapshot().docPath && docs.files?.length) await openDocument(docs.files[0].name);
    } catch {
      project.setDocs({ files: [], decisions: [] });
    }
  }

  async function initialize() {
    const [tasks] = await Promise.all([request("/api/tasks"), loadDocsMeta()]);
    project.setTasks(tasks);
  }

  return { initialize, loadDocsMeta, openDocument };
}
