export const commandCenterTemplate = `
  <dialog id="commandCenterDialog" class="command-center">
    <form method="dialog" id="commandCenterForm" class="cc-palette-form">
      <div class="cc-palette-head">
        <span class="cc-palette-prompt mono">&gt;</span>
        <input id="ccSearchInput" class="cc-search-input" type="search" placeholder="Search commands (add, set, list, install...)" autocomplete="off" />
        <span id="ccTitle" class="cc-palette-title">Command Center</span>
        <span class="cc-esc-hint mono">Esc</span>
        <button id="ccClose" class="btn icon-only" type="button" aria-label="Close">×</button>
      </div>
      <div class="cc-palette-body">
        <nav class="cc-cmd-list" aria-label="CLI Commands">
          <div id="ccGroupTask" class="cc-cmd-group">Task</div>
          <button type="button" class="cc-tab active" data-cc-tab="add" role="tab" aria-selected="true">
            <span class="cc-tab-cmd mono">add</span>
            <span id="ccTabAddLabel" class="cc-tab-label">Add Task</span>
          </button>
          <button type="button" class="cc-tab" data-cc-tab="set" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">set</span>
            <span id="ccTabSetLabel" class="cc-tab-label">Set Status</span>
          </button>
          <button type="button" class="cc-tab" data-cc-tab="edit" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">edit</span>
            <span id="ccTabEditLabel" class="cc-tab-label">Edit Fields</span>
          </button>
          <button type="button" class="cc-tab" data-cc-tab="split" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">split</span>
            <span id="ccTabSplitLabel" class="cc-tab-label">Split Task</span>
          </button>
          <button type="button" class="cc-tab" data-cc-tab="remove" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">remove</span>
            <span id="ccTabRemoveLabel" class="cc-tab-label">Remove</span>
          </button>

          <div id="ccGroupQuery" class="cc-cmd-group">Query &amp; AI</div>
          <button type="button" class="cc-tab" data-cc-tab="next" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">next</span>
            <span id="ccTabNextLabel" class="cc-tab-label">Next Prompt</span>
          </button>
          <button type="button" class="cc-tab" data-cc-tab="list" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">list</span>
            <span id="ccTabListLabel" class="cc-tab-label">Filter Tree</span>
          </button>

          <div id="ccGroupSetup" class="cc-cmd-group">Project &amp; Setup</div>
          <button type="button" class="cc-tab" data-cc-tab="install" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">install</span>
            <span id="ccTabInstallLabel" class="cc-tab-label">Agent Setup</span>
          </button>
          <button type="button" class="cc-tab" data-cc-tab="build" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">build</span>
            <span id="ccTabBuildLabel" class="cc-tab-label">Validate &amp; Build</span>
          </button>
          <button type="button" class="cc-tab" data-cc-tab="init" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">init</span>
            <span id="ccTabInitLabel" class="cc-tab-label">Init Project</span>
          </button>
          <button type="button" class="cc-tab" data-cc-tab="ui" role="tab" aria-selected="false">
            <span class="cc-tab-cmd mono">ui</span>
            <span id="ccTabUiLabel" class="cc-tab-label">Console CLI</span>
          </button>
        </nav>

        <div class="cc-cmd-pane">
          <div id="ccError" class="form-err" role="alert"></div>
          <div class="cc-runner-bar">
            <div class="cc-runner-row">
              <label id="ccPrefixLabel" for="ccCliPrefix" class="cc-runner-label">CLI runner</label>
              <select id="ccCliPrefix" class="ctrl cc-runner-select mono"></select>
            </div>
            <p id="ccPrefixHint" class="cc-runner-hint"></p>
          </div>

          <section class="cc-section cc-panel active" data-cc-panel="add" aria-labelledby="ccAddHeading">
            <div class="cc-cli-bar">
              <code id="ccAddCmd" class="cc-cli-code mono">slim-pm add root "New Task"</code>
              <button class="btn ghost" type="button" data-cc-copy-cmd="ccAddCmd"></button>
            </div>
            <h3 id="ccAddHeading">Add Task / Stage</h3>
            <p id="ccAddHint" class="cc-hint"></p>
            <div class="cc-grid-2">
              <div class="field"><label id="ccAddParentLabel" for="ccAddParent"></label><select id="ccAddParent" class="ctrl"></select></div>
              <div class="field"><label id="ccAddPriorityLabel" for="ccAddPriority"></label><select id="ccAddPriority" class="ctrl"></select></div>
              <div class="field"><label id="ccAddTitleLabel" for="ccAddTitle"></label><input id="ccAddTitle" class="ctrl" /></div>
              <div class="field"><label id="ccAddDocLabel" for="ccAddDoc"></label><input id="ccAddDoc" class="ctrl mono" /></div>
              <div class="field"><label id="ccAddTagsLabel" for="ccAddTags"></label><input id="ccAddTags" class="ctrl" /></div>
              <div class="field"><label id="ccAddNoteLabel" for="ccAddNote"></label><input id="ccAddNote" class="ctrl" /></div>
            </div>
            <div class="cc-actions"><button id="ccAddRun" class="btn primary" type="button"></button></div>
            <div id="ccAddResult" class="cc-result" aria-live="polite"></div>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="set" aria-labelledby="ccSetHeading">
            <div class="cc-cli-bar">
              <code id="ccSetCmd" class="cc-cli-code mono">slim-pm set P1.1 doing</code>
              <button class="btn ghost" type="button" data-cc-copy-cmd="ccSetCmd"></button>
            </div>
            <h3 id="ccSetHeading">Set Status</h3>
            <p id="ccSetHint" class="cc-hint"></p>
            <div class="cc-grid-2">
              <div class="field"><label id="ccSetTaskLabel" for="ccSetTask"></label><select id="ccSetTask" class="ctrl"></select></div>
              <div class="field"><label id="ccSetStatusLabel" for="ccSetStatus"></label><select id="ccSetStatus" class="ctrl"></select></div>
              <div class="field"><label id="ccSetPriorityLabel" for="ccSetPriority"></label><select id="ccSetPriority" class="ctrl"></select></div>
              <div class="field"><label id="ccSetNoteLabel" for="ccSetNote"></label><input id="ccSetNote" class="ctrl" /></div>
            </div>
            <div class="cc-actions"><button id="ccSetRun" class="btn primary" type="button"></button></div>
            <div id="ccSetResult" class="cc-result" aria-live="polite"></div>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="edit" aria-labelledby="ccEditHeading">
            <div class="cc-cli-bar">
              <code id="ccEditCmd" class="cc-cli-code mono">slim-pm edit P1.1</code>
              <button class="btn ghost" type="button" data-cc-copy-cmd="ccEditCmd"></button>
            </div>
            <h3 id="ccEditHeading">Edit Task</h3>
            <p id="ccEditHint" class="cc-hint"></p>
            <div class="cc-grid-2">
              <div class="field"><label id="ccEditTaskLabel" for="ccEditTask"></label><select id="ccEditTask" class="ctrl"></select></div>
              <div class="field"><label id="ccEditTitleLabel" for="ccEditTitle"></label><input id="ccEditTitle" class="ctrl" /></div>
              <div class="field"><label id="ccEditPriorityLabel" for="ccEditPriority"></label><select id="ccEditPriority" class="ctrl"></select></div>
              <div class="field"><label id="ccEditTagsLabel" for="ccEditTags"></label><input id="ccEditTags" class="ctrl" /></div>
              <div class="field"><label id="ccEditDocLabel" for="ccEditDoc"></label><input id="ccEditDoc" class="ctrl mono" /></div>
              <div class="field"><label id="ccEditNoteLabel" for="ccEditNote"></label><input id="ccEditNote" class="ctrl" /></div>
            </div>
            <label class="cc-option"><input id="ccEditFold" type="checkbox" /><span id="ccEditFoldLabel"></span></label>
            <div class="cc-actions"><button id="ccEditRun" class="btn primary" type="button"></button></div>
            <div id="ccEditResult" class="cc-result" aria-live="polite"></div>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="split" aria-labelledby="ccSplitHeading">
            <div class="cc-cli-bar">
              <code id="ccSplitCmd" class="cc-cli-code mono">slim-pm split P1.1 "Sub 1" "Sub 2"</code>
              <button class="btn ghost" type="button" data-cc-copy-cmd="ccSplitCmd"></button>
            </div>
            <h3 id="ccSplitHeading">Split Task</h3>
            <p id="ccSplitHint" class="cc-hint"></p>
            <div class="field"><label id="ccSplitTaskLabel" for="ccSplitTask"></label><select id="ccSplitTask" class="ctrl"></select></div>
            <div class="field" style="margin-top:10px;"><label id="ccSplitTitlesLabel" for="ccSplitTitles"></label><textarea id="ccSplitTitles" class="ctrl cc-textarea"></textarea></div>
            <div class="cc-actions"><button id="ccSplitRun" class="btn primary" type="button"></button></div>
            <div id="ccSplitResult" class="cc-result" aria-live="polite"></div>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="remove" aria-labelledby="ccRemoveHeading">
            <div class="cc-cli-bar">
              <code id="ccRemoveCmd" class="cc-cli-code mono">slim-pm remove P1.1</code>
              <button class="btn ghost" type="button" data-cc-copy-cmd="ccRemoveCmd"></button>
            </div>
            <h3 id="ccRemoveHeading">Remove Task</h3>
            <p id="ccRemoveHint" class="cc-hint"></p>
            <div class="field"><label id="ccRemoveTaskLabel" for="ccRemoveTask"></label><select id="ccRemoveTask" class="ctrl"></select></div>
            <label class="cc-option" style="margin-top:10px;"><input id="ccRemoveForce" type="checkbox" /><span id="ccRemoveForceLabel"></span></label>
            <div class="cc-actions"><button id="ccRemoveRun" class="btn danger" type="button"></button></div>
            <div id="ccRemoveResult" class="cc-result" aria-live="polite"></div>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="next" aria-labelledby="ccNextHeading">
            <div class="cc-cli-bar">
              <code id="ccNextCmd" class="cc-cli-code mono">slim-pm next --json</code>
              <button id="ccCopyNextCmd" class="btn ghost" type="button" data-cc-copy-cmd="ccNextCmd"></button>
            </div>
            <h3 id="ccNextHeading">Next AI prompt</h3><p id="ccNextHint" class="cc-hint"></p>
            <div class="cc-actions"><button id="ccNextGenerate" class="btn" type="button"></button><button id="ccNextCopy" class="btn primary" type="button" disabled></button></div>
            <textarea id="ccNextPrompt" class="ctrl cc-textarea mono" readonly aria-label="Generated next task prompt" style="margin-top:10px;"></textarea>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="list" aria-labelledby="ccListHeading">
            <div class="cc-cli-bar">
              <code id="ccListCmd" class="cc-cli-code mono">slim-pm list</code>
              <button class="btn ghost" type="button" data-cc-copy-cmd="ccListCmd"></button>
            </div>
            <h3 id="ccListHeading">Filter &amp; List</h3>
            <p id="ccListHint" class="cc-hint"></p>
            <div class="cc-grid-2">
              <div class="field"><label id="ccListStatusLabel" for="ccListStatus"></label><select id="ccListStatus" class="ctrl"></select></div>
              <div class="field"><label id="ccListPriorityLabel" for="ccListPriority"></label><select id="ccListPriority" class="ctrl"></select></div>
              <div class="field"><label id="ccListTagLabel" for="ccListTag"></label><select id="ccListTag" class="ctrl"></select></div>
              <div class="field"><label id="ccListSearchLabel" for="ccListSearch"></label><input id="ccListSearch" class="ctrl" /></div>
            </div>
            <div class="cc-actions"><button id="ccListApply" class="btn primary" type="button"></button></div>
            <pre id="ccListResult" class="cc-result mono" aria-live="polite"></pre>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="install" aria-labelledby="ccInstallHeading">
            <div class="cc-cli-bar">
              <code id="ccInstallCmd" class="cc-cli-code mono">slim-pm install --target agents</code>
              <button id="ccCopyInstallCmd" class="btn ghost" type="button" data-cc-copy-cmd="ccInstallCmd"></button>
            </div>
            <h3 id="ccInstallHeading">Install</h3>
            <p id="ccInstallHint" class="cc-hint"></p>
            <div class="field"><label id="ccScopeLabel"></label><div class="cc-options">
              <label class="cc-option"><input type="radio" name="ccScope" value="project" checked /><span id="ccProjectLabel"></span></label>
              <label class="cc-option"><input type="radio" name="ccScope" value="global" /><span id="ccGlobalLabel"></span></label>
            </div></div>
            <div class="field"><label id="ccTargetsLabel"></label><div class="cc-options">
              <label class="cc-option"><input type="checkbox" name="ccTarget" value="agents" checked /><span>Agents</span></label>
              <label class="cc-option"><input type="checkbox" name="ccTarget" value="claude" /><span>Claude</span></label>
              <label class="cc-option"><input type="checkbox" name="ccTarget" value="cursor" /><span>Cursor</span></label>
            </div></div>
            <label class="cc-option"><input id="ccForce" type="checkbox" /><span id="ccForceLabel"></span></label>
            <div class="cc-actions"><button id="ccInstallPreview" class="btn" type="button"></button><button id="ccInstallApply" class="btn primary" type="button" disabled></button></div>
            <div id="ccInstallResult" class="cc-result" aria-live="polite"></div>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="build" aria-labelledby="ccBuildHeading">
            <div class="cc-cli-bar">
              <code id="ccBuildCmd" class="cc-cli-code mono">slim-pm build</code>
              <button id="ccCopyBuildCmd" class="btn ghost" type="button" data-cc-copy-cmd="ccBuildCmd"></button>
            </div>
            <h3 id="ccBuildHeading">Build check</h3><p id="ccBuildHint" class="cc-hint"></p>
            <div class="cc-actions"><button id="ccBuildRun" class="btn primary" type="button"></button></div>
            <div id="ccBuildResult" class="cc-result" aria-live="polite"></div>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="init" aria-labelledby="ccInitHeading">
            <div class="cc-cli-bar">
              <code id="ccInitCmd" class="cc-cli-code mono">slim-pm init</code>
              <button class="btn ghost" type="button" data-cc-copy-cmd="ccInitCmd"></button>
            </div>
            <h3 id="ccInitHeading">Initialize Project</h3>
            <p id="ccInitHint" class="cc-hint"></p>
            <div class="cc-grid-2">
              <div class="field"><label id="ccInitProjectLabel" for="ccInitProject"></label><input id="ccInitProject" class="ctrl" /></div>
              <div class="field" style="justify-content:flex-end;"><label class="cc-option"><input id="ccInitForce" type="checkbox" /><span id="ccInitForceLabel"></span></label></div>
            </div>
            <div id="ccInitResult" class="cc-result" aria-live="polite"></div>
          </section>

          <section class="cc-section cc-panel" data-cc-panel="ui" aria-labelledby="ccUiHeading">
            <div class="cc-cli-bar">
              <code id="ccUiCmd" class="cc-cli-code mono">slim-pm ui --port 4173</code>
              <button class="btn ghost" type="button" data-cc-copy-cmd="ccUiCmd"></button>
            </div>
            <h3 id="ccUiHeading">Web Console Launch</h3>
            <p id="ccUiHint" class="cc-hint"></p>
            <div class="cc-grid-2">
              <div class="field"><label id="ccUiPortLabel" for="ccUiPort"></label><input id="ccUiPort" class="ctrl mono" type="number" min="1" max="65535" value="4173" /></div>
              <div class="field"><label id="ccUiLangLabel" for="ccUiLang"></label><select id="ccUiLang" class="ctrl"><option value="auto">auto</option><option value="zh">zh</option><option value="en">en</option></select></div>
            </div>
            <div id="ccUiResult" class="cc-result" aria-live="polite"></div>
          </section>
        </div>
      </div>
    </form>
  </dialog>
`;
