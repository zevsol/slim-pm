const versionedTaskWrites = new Set([
  "/api/set", "/api/add", "/api/edit", "/api/remove", "/api/split", "/api/note"
]);

export function createApi({ csrfToken, getTaskVersion, onConflict, onWrite, conflictMessage, fetchRequest = fetch }) {
  async function request(url, body, { mutates = true } = {}) {
    const isPost = body !== undefined;
    const versioned = isPost && versionedTaskWrites.has(url);
    const version = versioned ? getTaskVersion() : undefined;
    const payload = version === undefined ? body : { ...body, expectedUpdatedAt: version };
    const response = await fetchRequest(url, isPost ? {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Slim-PM-Token": csrfToken },
      body: JSON.stringify(payload)
    } : { cache: "no-store" });
    const data = await response.json();
    if (versioned && response.status === 409 && data.currentUpdatedAt !== undefined) {
      const message = conflictMessage();
      onConflict(message);
      throw new Error(message);
    }
    if (!response.ok) throw new Error(data.error || "Request failed");
    if (isPost && mutates) onWrite();
    return data;
  }

  async function readDocument(path) {
    try {
      return await request("/api/doc?file=" + encodeURIComponent(path));
    } catch (err) {
      return { path, content: "", missing: true, error: err.message || "Failed to load document." };
    }
  }

  return { request, readDocument };
}
