import { MARKMAP_PATH } from "../base/constants.js";
import { icon } from "../base/icons.js";

export function createMarkmapView({ document, t, request, copyText, onLoaded }) {
  let content = null;
  let loading = false;

  async function load(force = false) {
    if (!force && (loading || content)) return;
    loading = true;
    try {
      content = await request("/api/doc?file=" + MARKMAP_PATH);
    } catch (err) {
      content = { path: MARKMAP_PATH, content: "", error: err?.message || "Failed to load roadmap.markmap.md." };
    } finally {
      loading = false;
    }
    onLoaded();
  }

  function invalidate(reload = false) {
    content = null;
    if (reload) void load(true);
  }

  function render(container) {
    const shell = document.createElement("div");
    shell.className = "doc-shell";
    const bar = document.createElement("div");
    bar.className = "doc-tabs";
    bar.innerHTML = '<span class="mono" style="font-size:12px;font-weight:600;">roadmap.markmap.md</span>';
    const cpBtn = document.createElement("button");
    cpBtn.type = "button";
    cpBtn.className = "btn";
    cpBtn.innerHTML = '<span class="icon" style="width:14px;height:14px;">' + icon("copy") + "</span><span>" + t("copyMd") + "</span>";
    cpBtn.onclick = () => copyText(content && content.content ? content.content : "");
    bar.appendChild(cpBtn);
    shell.appendChild(bar);
    const body = document.createElement("div");
    body.className = "doc-content";
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.className = "mono";
    if (content) {
      code.textContent = content.error ? "> " + content.error : content.content;
    } else {
      code.textContent = t("loadingMarkmap");
      if (!loading) load(true);
    }
    pre.appendChild(code);
    body.appendChild(pre);
    shell.appendChild(body);
    container.appendChild(shell);
  }

  return { load, invalidate, render, hasContent: () => Boolean(content) };
}
