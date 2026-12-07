export const drawerTemplate = `
  <aside id="inspectorDrawer" class="drawer" aria-hidden="true">
    <div class="drawer-head">
      <div style="display:flex;align-items:center;gap:8px;min-width:0;">
        <span id="dIdChip" class="id-chip mono"></span>
        <span id="dHeadingBadge" class="active-pill">Inspector</span>
      </div>
      <div style="display:flex;align-items:center;gap:4px;">
        <button id="copyPromptBtn" class="btn ghost icon-only" type="button"></button>
        <button id="copyIdBtn" class="btn ghost icon-only" type="button"></button>
        <button id="closeDrawerBtn" class="btn ghost icon-only" type="button"></button>
      </div>
    </div>

    <form id="drawerForm" class="drawer-body">
      <div id="drawerError" class="form-err"></div>
      <div class="field">
        <label id="lblTaskTitle"></label>
        <input id="dTitle" class="drawer-title-input" type="text" required />
      </div>

      <div class="meta-matrix">
        <div class="field">
          <label id="lblStatus"></label>
          <select id="dStatus" class="ctrl"></select>
          <div id="dParentStatus" class="stage-badge" style="display:none;width:fit-content;padding:6px 8px;"></div>
        </div>
        <div class="field">
          <label id="lblPriority"></label>
          <select id="dPriority" class="ctrl"></select>
        </div>
        <div class="field" id="dAssigneeField">
          <label id="lblAssignee" for="dAssignee"></label>
          <input id="dAssignee" class="ctrl" type="text" placeholder="@zevsol / Codex" />
        </div>
        <div class="field">
          <label id="lblDepends"></label>
          <input id="dDepends" class="ctrl mono" placeholder="P1.1, P1.2" />
        </div>
        <div class="field">
          <label id="lblDoc"></label>
          <div class="doc-input-row">
            <input id="dDoc" class="ctrl mono" placeholder="docs/spec.md" />
            <button id="dDocOpenBtn" class="btn ghost icon-only" type="button"></button>
          </div>
        </div>
      </div>

      <div class="field">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <label id="lblDrawerTags"></label>
          <span id="dTagCount" class="mono" style="font-size:11px;color:var(--text-faint);"></span>
        </div>
        <div id="dTagPicker" class="tag-picker"></div>
        <input id="dTagInput" class="ctrl" type="text" />
      </div>

      <div class="field">
        <label id="lblNotes"></label>
        <div class="notes-box">
          <textarea id="dNote" class="ctrl" rows="4"></textarea>
          <div id="dChildChecklist"></div>
        </div>
      </div>

      <div class="fold-card">
        <div class="switch-row">
          <span id="lblMarkmapFold" style="font-size:12.5px;font-weight:600;">Markmap Fold</span>
          <button id="dFoldSwitch" class="switch-btn" type="button" aria-pressed="false"><span class="switch-knob"></span></button>
        </div>
        <div id="lblFoldDesc" style="font-size:11.5px;color:var(--text-dim);"></div>
        <div id="dSubtaskStat" class="mono" style="font-size:11px;color:var(--text-faint);border-top:1px solid var(--border);padding-top:6px;"></div>
      </div>
    </form>

    <div class="drawer-foot">
      <div id="externalUpdateNote" class="external-update-note"></div>
      <div id="unsavedBar" class="unsaved-bar">
        <span id="unsavedBarText"></span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button id="unsavedCancelBtn" class="btn" type="button"></button>
          <button id="unsavedDiscardBtn" class="btn danger" type="button"></button>
          <button id="unsavedSaveBtn" class="btn primary" type="button"></button>
        </div>
      </div>
      <div id="deleteBar" class="delete-bar">
        <span id="deleteBarText"></span>
        <div style="display:flex;gap:6px;">
          <button id="deleteCancelBtn" class="btn" type="button"></button>
          <button id="deleteConfirmBtn" class="btn danger" type="button"></button>
        </div>
      </div>
      <div class="foot-bar">
        <div style="display:flex;gap:4px;align-items:center;">
          <button id="dAddChildBtn" class="btn ghost" type="button"></button>
          <button id="dSplitBtn" class="btn ghost" type="button"></button>
          <button id="dDeleteBtn" class="btn ghost icon-only" type="button" style="color:var(--danger);"></button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <span id="saveStateText" class="mono" style="font-size:11px;color:var(--secondary);"></span>
          <button id="dSaveBtn" class="btn primary" type="submit" form="drawerForm"></button>
        </div>
      </div>
    </div>
  </aside>
`;
