import { icon } from "../base/icons.js";

export function createFeedback({ document, clipboard, t }) {
  let toastTimer;

  function toast(message, isError = false) {
    const element = document.getElementById("toast");
    element.textContent = message;
    element.className = "toast" + (isError ? " error" : "");
    element.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { element.style.display = "none"; }, 2400);
  }

  async function copyText(text) {
    try {
      await clipboard.writeText(text);
      toast(t("copied"));
    } catch {
      toast(t("clipboardUnavailable"), true);
    }
  }

  function renderSyncState(status) {
    const button = document.getElementById("syncBtn");
    const labels = { synced: t("synced"), syncing: t("syncing"), pending: t("updateAvailable"), error: t("syncError") };
    button.dataset.sync = status;
    button.title = status === "synced" ? t("refreshNow") : labels[status];
    document.getElementById("syncText").textContent = labels[status] || labels.synced;
    document.getElementById("syncBadgeIcon").innerHTML = icon(status === "syncing" ? "sync" : "cloud");
  }

  function renderPendingUpdate(pending, drawerOpen) {
    const note = document.getElementById("externalUpdateNote");
    note.textContent = pending ? t("externalUpdate") : "";
    note.classList.toggle("open", Boolean(pending && drawerOpen));
  }

  return { toast, copyText, renderSyncState, renderPendingUpdate };
}
