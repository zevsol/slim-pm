import { STATUS_KEYS } from "../base/constants.js";
import { statusLabel } from "../base/i18n.js";

export function createDrawerForm({ document, t, getTasks, onDirty, toggleChecklist }) {
  let drawerTags = [];
  let drawerFold = false;

  function renderDrawerTags() {
    const picker = document.getElementById("dTagPicker");
    picker.innerHTML = "";
    document.getElementById("dTagCount").textContent = drawerTags.length;

    for (const tg of drawerTags) {
      const pill = document.createElement("span");
      pill.className = "active-tag-pill mono";
      const sp = document.createElement("span");
      sp.textContent = "#" + tg;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.textContent = "×";
      rm.onclick = () => {
        drawerTags = drawerTags.filter((x) => x.toLowerCase() !== tg.toLowerCase());
        onDirty();
        renderDrawerTags();
      };
      pill.appendChild(sp);
      pill.appendChild(rm);
      picker.appendChild(pill);
    }

    const suggestions = (getTasks()?.allTags || []).filter(
      (tg) => !drawerTags.some((x) => x.toLowerCase() === tg.toLowerCase())
    );
    for (const tg of suggestions) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "suggest-tag-btn mono";
      b.textContent = "+ #" + tg;
      b.onclick = () => {
        addDrawerTagToken(tg);
        onDirty();
      };
      picker.appendChild(b);
    }
  }

  function addDrawerTagToken(raw) {
    const items = String(raw || "").split(",").map((s) => s.trim().replace(/^#+/, "")).filter(Boolean);
    for (const item of items) {
      if (!drawerTags.some((x) => x.toLowerCase() === item.toLowerCase())) drawerTags.push(item);
    }
    renderDrawerTags();
  }

  function renderDrawerChecklist(node) {
    const box = document.getElementById("dChildChecklist");
    box.innerHTML = "";
    if (!node || !node.children || node.children.length === 0) return;
    for (const ch of node.children) {
      if (ch.isParent) continue;
      const lbl = document.createElement("label");
      lbl.className = "subtask-check-item" + (ch.computedStatus === "done" ? " is-done" : "");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = ch.computedStatus === "done";
      cb.onchange = () => toggleChecklist(node.id, ch.id, cb.checked);
      const tx = document.createElement("span");
      tx.textContent = ch.id + " · " + ch.title;
      lbl.appendChild(cb);
      lbl.appendChild(tx);
      box.appendChild(lbl);
    }
  }

  function refreshDrawerLabels(node) {
    document.getElementById("dIdChip").textContent = node.id;
    document.getElementById("dHeadingBadge").textContent = t("inspector");
    document.getElementById("lblTaskTitle").textContent = t("lblTitle");
    document.getElementById("lblStatus").textContent = t("lblStatus");
    document.getElementById("lblPriority").textContent = t("lblPriority");
    document.getElementById("lblAssignee").textContent = t("lblAssignee");
    document.getElementById("lblDepends").textContent = t("lblDepends");
    document.getElementById("lblDoc").textContent = t("lblDoc");
    document.getElementById("lblDrawerTags").textContent = t("lblTags");
    document.getElementById("lblNotes").textContent = t("lblNotes");
    document.getElementById("dTagInput").placeholder = t("tagInputPh");
    document.getElementById("dNote").placeholder = t("notePh");
    document.getElementById("lblMarkmapFold").textContent = t("foldTitle");
    document.getElementById("lblFoldDesc").textContent = t("foldDesc");
    document.getElementById("dAddChildBtn").textContent = t("btnChild");
    document.getElementById("dSplitBtn").textContent = t("btnSplit");
    document.getElementById("dSaveBtn").textContent = t("btnSave");
    document.getElementById("copyPromptBtn").title = t("copyPrompt");
    document.getElementById("copyIdBtn").title = t("copyId");
    document.getElementById("deleteCancelBtn").textContent = t("btnCancel");
    document.getElementById("deleteConfirmBtn").textContent = t("btnConfirmDelete");
    document.getElementById("unsavedBarText").textContent = t("unsavedPrompt");
    document.getElementById("unsavedCancelBtn").textContent = t("btnCancel");
    document.getElementById("unsavedDiscardBtn").textContent = t("discardChanges");
    document.getElementById("unsavedSaveBtn").textContent = t("saveAndContinue");
  }

  function populate(node, preserveEdits) {
    refreshDrawerLabels(node);

    const prSel = document.getElementById("dPriority");
    const prevPrio = prSel.value;
    prSel.innerHTML =
      '<option value="none">' + t("none") + '</option>' +
      '<option value="P0">' + t("prioP0") + '</option>' +
      '<option value="P1">' + t("prioP1") + '</option>' +
      '<option value="P2">' + t("prioP2") + "</option>";

    const stSel = document.getElementById("dStatus");
    const prevStatus = stSel.value;
    const pInfo = document.getElementById("dParentStatus");
    if (node.isParent) {
      stSel.style.display = "none";
      pInfo.style.display = "inline-flex";
      pInfo.textContent = statusLabel(node.computedStatus, t) + " (" + t("autoAgg") + " " + node.doneCount + "/" + node.totalCount + ")";
    } else {
      stSel.style.display = "block";
      pInfo.style.display = "none";
      stSel.innerHTML = "";
      for (const k of STATUS_KEYS) {
        const o = document.createElement("option");
        o.value = k;
        o.textContent = statusLabel(k, t);
        if ((preserveEdits ? prevStatus : node.computedStatus) === k) o.selected = true;
        stSel.appendChild(o);
      }
    }

    document.getElementById("dSplitBtn").style.display = node.isParent ? "none" : "inline-flex";
    document.getElementById("dAssigneeField").style.display = node.isParent ? "none" : "";
    document.getElementById("dSubtaskStat").textContent = node.isParent
      ? node.children.length + " " + t("subtasksCount") + " · " + node.doneCount + " " + t("completedWord")
      : node.id;

    if (preserveEdits) {
      prSel.value = prevPrio || "none";
      renderDrawerTags();
      renderDrawerChecklist(node);
      return;
    }

    document.getElementById("dTitle").value = node.title || "";
    document.getElementById("dDepends").value = (node.dependsOn || []).join(", ");
    document.getElementById("dDoc").value = node.doc || "";
    document.getElementById("dNote").value = node.note || "";
    document.getElementById("dAssignee").value = node.assignee || "";
    document.getElementById("drawerError").classList.remove("show");
    document.getElementById("deleteBar").classList.remove("open");

    prSel.value = node.priority || "none";
    drawerFold = Boolean(node.fold);
    document.getElementById("dFoldSwitch").classList.toggle("on", drawerFold);
    document.getElementById("dFoldSwitch").setAttribute("aria-pressed", String(drawerFold));

    drawerTags = [...(node.tags || [])];
    document.getElementById("dTagInput").value = "";
    renderDrawerTags();
    renderDrawerChecklist(node);
  }

  function bind() {
    ["dTitle", "dStatus", "dPriority", "dAssignee", "dDepends", "dDoc", "dNote", "dTagInput"].forEach((id) => {
      document.getElementById(id).addEventListener("input", () => onDirty());
      document.getElementById(id).addEventListener("change", () => onDirty());
    });
    document.getElementById("dTagInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();
        if (e.target.value.trim()) {
          addDrawerTagToken(e.target.value);
          e.target.value = "";
          onDirty();
        }
      }
    });
    document.getElementById("dFoldSwitch").onclick = () => {
      drawerFold = !drawerFold;
      document.getElementById("dFoldSwitch").classList.toggle("on", drawerFold);
      document.getElementById("dFoldSwitch").setAttribute("aria-pressed", String(drawerFold));
      onDirty();
    };
  }

  function readPayload(node) {
    const tagInput = document.getElementById("dTagInput");
    if (tagInput.value.trim()) {
      addDrawerTagToken(tagInput.value.trim());
      tagInput.value = "";
    }
    const payload = {
      id: node.id,
      title: document.getElementById("dTitle").value,
      priority: document.getElementById("dPriority").value,
      depends: document.getElementById("dDepends").value,
      tags: [...drawerTags],
      doc: document.getElementById("dDoc").value,
      note: document.getElementById("dNote").value,
      ...(node.isParent ? {} : { assignee: document.getElementById("dAssignee").value }),
      fold: drawerFold
    };
    if (!node.isParent) payload.status = document.getElementById("dStatus").value;
    return payload;
  }

  return { populate, bind, readPayload };
}
