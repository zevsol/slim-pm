export function createDialogs(document) {
  function syncBodyLock() {
    document.body.classList.toggle("modal-open", Boolean(document.querySelector("dialog[open]")));
  }

  function mount(dialog) {
    dialog.addEventListener("close", syncBodyLock);
  }

  function open(dialog, focus) {
    if (!dialog.open) dialog.showModal();
    syncBodyLock();
    if (focus) setTimeout(focus, 0);
  }

  return { mount, open };
}
