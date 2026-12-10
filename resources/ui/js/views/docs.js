import { escapeHtml } from "../base/escape.js";
import { emptyMessage } from "../shared/dom.js";
import { renderMarkdownHtml } from "../shared/markdown.js";

export function renderDocs(container, { docs, docPath, activeDoc }, { document, t, openDocument }) {
  const files = docs?.files || [];
  if (files.length === 0 && !activeDoc) {
    container.appendChild(emptyMessage(document, t("noDocs")));
    return;
  }
  const shell = document.createElement("div");
  shell.className = "doc-shell";
  const tabs = document.createElement("div");
  tabs.className = "doc-tabs";
  const left = document.createElement("div");
  left.className = "chip-row";

  for (const f of files) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip-btn mono" + (docPath === f.name || docPath === f.path ? " active" : "");
    b.textContent = f.name;
    b.onclick = () => openDocument(f.name);
    left.appendChild(b);
  }
  if (activeDoc && !activeDoc.missing && !files.some((f) => f.path === activeDoc.path || f.name === docPath)) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip-btn mono active";
    b.textContent = activeDoc.path;
    left.appendChild(b);
  }
  tabs.appendChild(left);

  if (activeDoc) {
    const pathInfo = document.createElement("span");
    pathInfo.className = "mono";
    pathInfo.style.cssText = "font-size:11px;color:var(--text-faint);";
    pathInfo.textContent = activeDoc.path;
    tabs.appendChild(pathInfo);
  }
  shell.appendChild(tabs);

  const body = document.createElement("div");
  body.className = "doc-content";
  if (activeDoc && activeDoc.missing) {
    const missing = document.createElement("div");
    missing.className = "empty-box";
    const title = document.createElement("strong");
    title.textContent = t("missingDocTitle");
    const desc = document.createElement("div");
    desc.style.marginTop = "6px";
    desc.textContent = t("missingDocBody") + " " + activeDoc.path;
    missing.appendChild(title);
    missing.appendChild(desc);
    body.appendChild(missing);
  } else {
    body.innerHTML = activeDoc ? renderMarkdownHtml(activeDoc.content) : "<p>" + escapeHtml(t("loading")) + "</p>";
  }
  shell.appendChild(body);
  container.appendChild(shell);
}
