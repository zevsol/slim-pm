import { escapeHtml } from "../base/escape.js";
import { icon } from "../base/icons.js";
import { statusLabel } from "../base/i18n.js";
import { findNodeById } from "../model/selectors.js";
import { emptyMessage } from "../shared/dom.js";

export function createDecisionsView({ document, t, copyText, openDocument, openTask, renderMain }) {
  let highlightedId = "";
  let selectedId = "";

  function render(container, { docs, tasks }) {
    const list = docs?.decisions || [];
    if (list.length === 0) {
      container.appendChild(emptyMessage(document, t("emptyDecisions")));
      return;
    }
    const selected = list.find((dec) => highlightedId && dec.id.toUpperCase() === highlightedId) ||
      list.find((dec) => dec.id === selectedId) || list[0];
    selectedId = selected.id;
    const layout = document.createElement("div");
    layout.className = "decisions-layout";

    // Column 1: Decisions Registry
    const leftCol = document.createElement("div");
    const leftHead = document.createElement("div");
    leftHead.className = "decisions-col-head";
    leftHead.innerHTML = "<span>" + escapeHtml(t("decRegistry")) + '</span><span class="mono">' + list.length + "</span>";
    leftCol.appendChild(leftHead);

    const nav = document.createElement("nav");
    nav.className = "decisions-list";
    nav.setAttribute("aria-label", t("viewDecisions"));
    for (const dec of list) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "decision-select" + (dec.id === selected.id ? " active" : "");
      btn.setAttribute("aria-pressed", String(dec.id === selected.id));

      const top = document.createElement("div");
      top.className = "decision-select-top";
      const decIdSpan = document.createElement("span");
      decIdSpan.className = "id-chip mono";
      decIdSpan.textContent = dec.id;
      const decDateSpan = document.createElement("span");
      decDateSpan.className = "mono";
      decDateSpan.style.cssText = "font-size:10.5px;color:var(--text-faint);";
      decDateSpan.textContent = dec.date;
      top.append(decIdSpan, decDateSpan);

      const title = document.createElement("span");
      title.className = "decision-select-title";
      title.textContent = dec.title;

      const preview = document.createElement("span");
      preview.className = "decision-select-preview";
      preview.textContent = dec.decision || "";

      const meta = document.createElement("div");
      meta.className = "decision-select-meta mono";
      const approverMeta = document.createElement("span");
      approverMeta.textContent = dec.approvedBy ? "@ " + dec.approvedBy : "";
      const linkedMeta = document.createElement("span");
      linkedMeta.style.color = "var(--primary)";
      linkedMeta.textContent = dec.linkedTasks && dec.linkedTasks.length ? dec.linkedTasks.join(", ") : "";
      meta.append(approverMeta, linkedMeta);

      btn.append(top, title, preview);
      if (dec.approvedBy || (dec.linkedTasks && dec.linkedTasks.length)) btn.appendChild(meta);
      btn.onclick = () => { highlightedId = ""; selectedId = dec.id; renderMain(); };
      nav.appendChild(btn);
    }
    leftCol.appendChild(nav);

    // Column 2: Document Reader
    const detail = document.createElement("article");
    const isHit = highlightedId && selected.id.toUpperCase() === highlightedId;
    detail.className = "dec-card decision-detail decision-reader" + (isHit ? " highlight" : "");

    const head = document.createElement("div");
    head.className = "dec-head";
    const heading = document.createElement("div");
    heading.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";
    const id = document.createElement("span");
    id.className = "id-chip mono";
    id.textContent = selected.id;
    const badge = document.createElement("span");
    badge.className = "nav-tag-muted mono";
    badge.style.textTransform = "uppercase";
    badge.textContent = t("decRecordBadge");
    heading.append(id, badge);

    const copyDecBtn = document.createElement("button");
    copyDecBtn.type = "button";
    copyDecBtn.className = "btn ghost";
    copyDecBtn.innerHTML = '<span class="icon" style="width:14px;height:14px;">' + icon("copy") + "</span><span>" + escapeHtml(t("copyMd")) + "</span>";
    copyDecBtn.onclick = () => {
      const lines = [
        "### " + selected.id + " | " + selected.date + " | " + selected.title,
        "- **Decision**: " + (selected.decision || ""),
        "- **Reason**: " + (selected.reason || ""),
        "- **Linked Task**: " + (selected.linkedTasks && selected.linkedTasks.length ? selected.linkedTasks.join(", ") : "none")
      ];
      if (selected.approvedBy) lines.push("- **Approved By**: " + selected.approvedBy);
      copyText(lines.join("\n"));
    };
    head.append(heading, copyDecBtn);
    detail.appendChild(head);

    const readerTitle = document.createElement("h2");
    readerTitle.className = "decision-reader-title";
    readerTitle.textContent = selected.title;
    detail.appendChild(readerTitle);

    const metaStrip = document.createElement("div");
    metaStrip.className = "dec-meta-strip";
    const metaGroup = document.createElement("div");
    metaGroup.className = "dec-meta-group";

    const dateItem = document.createElement("div");
    dateItem.className = "dec-meta-item";
    dateItem.innerHTML = '<span class="dec-meta-lbl">' + escapeHtml(t("decEffectiveDate")) + '</span><span class="dec-meta-val mono">' + escapeHtml(selected.date) + "</span>";
    const appItem = document.createElement("div");
    appItem.className = "dec-meta-item";
    appItem.innerHTML = '<span class="dec-meta-lbl">' + escapeHtml(t("decApprover")) + '</span><span class="dec-meta-val">' + escapeHtml(selected.approvedBy || t("decUnassigned")) + "</span>";
    metaGroup.append(dateItem, appItem);
    metaStrip.appendChild(metaGroup);
    detail.appendChild(metaStrip);

    if (selected.decision) {
      const sec1 = document.createElement("div");
      sec1.className = "dec-section";
      sec1.innerHTML = '<div class="dec-section-head"><span class="dec-section-num mono">01</span><span>' + escapeHtml(t("decisionLbl")) + "</span></div>";
      const box = document.createElement("div");
      box.className = "dec-callout";
      box.textContent = selected.decision;
      sec1.appendChild(box);
      detail.appendChild(sec1);
    }
    if (selected.reason) {
      const sec2 = document.createElement("div");
      sec2.className = "dec-section";
      sec2.innerHTML = '<div class="dec-section-head"><span class="dec-section-num mono">02</span><span>' + escapeHtml(t("reasonLbl")) + "</span></div>";
      const body = document.createElement("div");
      body.className = "dec-reason-body";
      body.textContent = selected.reason;
      sec2.appendChild(body);
      detail.appendChild(sec2);
    }

    // Column 3: Record Context & Linked Tasks Inspector
    const rightCol = document.createElement("aside");
    rightCol.className = "dec-inspector";
    const rightHead = document.createElement("div");
    rightHead.className = "decisions-col-head";
    rightHead.textContent = t("decContextTitle");
    rightCol.appendChild(rightHead);

    const metaCard = document.createElement("div");
    metaCard.className = "dec-side-card";
    metaCard.innerHTML =
      '<div class="dec-kv"><span class="dec-kv-lbl">ID</span><span class="id-chip mono">' + escapeHtml(selected.id) + "</span></div>" +
      '<div class="dec-kv"><span class="dec-kv-lbl">' + escapeHtml(t("decEffectiveDate")) + '</span><span class="mono">' + escapeHtml(selected.date) + "</span></div>" +
      '<div class="dec-kv"><span class="dec-kv-lbl">' + escapeHtml(t("decApprover")) + '</span><span>' + escapeHtml(selected.approvedBy || t("decUnassigned")) + "</span></div>";
    const openRawBtn = document.createElement("button");
    openRawBtn.type = "button";
    openRawBtn.className = "btn";
    openRawBtn.style.alignSelf = "flex-start";
    openRawBtn.innerHTML = '<span class="icon" style="width:14px;height:14px;">' + icon("open") + "</span><span>" + escapeHtml(t("decOpenRaw")) + "</span>";
    openRawBtn.onclick = () => openDocument("decisions.md");
    metaCard.appendChild(openRawBtn);
    rightCol.appendChild(metaCard);

    const linkCard = document.createElement("div");
    linkCard.className = "dec-side-card";
    const linkTitle = document.createElement("div");
    linkTitle.className = "dec-meta-lbl";
    linkTitle.textContent = t("linkedTaskLbl");
    linkCard.appendChild(linkTitle);

    if (selected.linkedTasks && selected.linkedTasks.length > 0) {
      for (const tid of selected.linkedTasks) {
        const taskNode = findNodeById(tasks, tid);
        const tBtn = document.createElement("button");
        tBtn.type = "button";
        tBtn.className = "dec-task-link";
        tBtn.onclick = () => openTask(tid, "decisions");
        const topRow = document.createElement("div");
        topRow.className = "dec-task-link-top";
        const idEl = document.createElement("span");
        idEl.className = "mono";
        idEl.style.cssText = "font-weight:600;color:var(--primary);";
        idEl.textContent = tid;
        topRow.appendChild(idEl);
        if (taskNode) {
          const st = document.createElement("span");
          st.className = "status-chip st-" + taskNode.computedStatus;
          st.textContent = statusLabel(taskNode.computedStatus, t);
          topRow.appendChild(st);
        }
        tBtn.appendChild(topRow);
        if (taskNode) {
          const tTitle = document.createElement("span");
          tTitle.style.cssText = "color:var(--text-dim);font-size:11.5px;line-height:1.35;";
          tTitle.textContent = taskNode.title;
          tBtn.appendChild(tTitle);
        }
        linkCard.appendChild(tBtn);
      }
    } else {
      const noneEl = document.createElement("span");
      noneEl.style.cssText = "font-size:12px;color:var(--text-faint);";
      noneEl.textContent = t("none");
      linkCard.appendChild(noneEl);
    }
    rightCol.appendChild(linkCard);

    layout.append(leftCol, detail, rightCol);
    container.appendChild(layout);
  }

  function highlight(id) {
    highlightedId = id.toUpperCase();
  }

  function selectAndHighlight(id) {
    selectedId = id;
    highlight(id);
  }

  return { render, highlight, selectAndHighlight };
}
