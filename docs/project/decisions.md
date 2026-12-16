# Decision & Change Log (Append-Only)

> Rule: Append 3-5 lines at the bottom only when locking scope, architecture, or changing rules. Never store execution status here; link follow-up work to `tasks.json` via `Linked Task: <id>`.

## Entry Template

```markdown
### DEC-XXX | YYYY-MM-DD | <Short Title>
- **Decision**: <What was decided>
- **Reason**: <One-sentence rationale>
- **Linked Task**: <e.g. P1.1 / none>
```

---

### DEC-001 | 2026-11-29 | Initialize slim-pm lightweight workflow
- **Decision**: Adopt flat `tasks.json` + auto-generated Markmap + concise `overview.md` + append-only `decisions.md` with hard line caps.
- **Reason**: Minimize AI context token burn while keeping humans and agents synchronized.
- **Linked Task**: `P1.1`


### DEC-002 | 2026-11-29 | Dual-mode distribution (Agent Skill + zero-dep npm CLI)
- **Decision**: Publish one repo as both an Agent Skill (`SKILL.md` + `scripts/pm.mjs` + `resources/`) and a zero-dependency npm package exposing `npx slim-pm` (including `install`, `init`, `ui`).
- **Reason**: Lets users install via either `npx slim-pm install` or community skill installers with zero external runtime dependencies.
- **Linked Task**: `P2.1`, `P2.2`

### DEC-003 | 2026-11-29 | English-first bilingual docs & 2-step Quickstart
- **Decision**: Keep `README.md`, `SKILL.md`, and UI copy concise English-first with a companion `README.zh-CN.md`, and trim the homepage to a 2-step Quickstart with full CLI reference collapsed.
- **Reason**: Maximizes global open-source adoption while minimizing cognitive load for humans and token burn for AI agents.
- **Linked Task**: `P3.1`

### DEC-004 | 2026-11-29 | Standard SKILL.md + Node.js/npm distribution & fallback
- **Decision**: Keep `SKILL.md` as single source of truth (built-in `.agents`/`.claude`/`.cursor` targets only; delegate other agents to `npx skills add`) and distribute via zero-dep npm (`slim-pm` or scoped `@<owner>/slim-pm`) with `npx github:<owner>/slim-pm` as zero-registry fallback.
- **Reason**: Avoids per-AI adapter bloat while delivering a ~24KB cross-platform package usable with or without npm registry publication.
- **Linked Task**: `P4.3`, `P4.4`

### DEC-005 | 2026-11-30 | Web UI 表单选择器化、优先级体系与图形化命令中心
- **Decision**: 新增阶段/子任务改用宽面板与可视化选择器（前置依赖、标签、关联文档均改为点选，减少手动输入）；优先级维持 `P0/P1/P2` + 无优先级共 4 档并配语义文案；在 Web UI 新增图形化命令管理页（Command Center）覆盖 `install`/`next`/`build`/新增决策等操作。
- **Reason**: 降低人工输入错误率与认知负担，避免过多优先级档位引发决策疲劳，同时把 CLI 能力无痛图形化。
- **Linked Task**: `P6.3`, `P6.4`

### DEC-006 | 2026-11-30 | 公开文档第一人称用户视角与推广就绪标准
- **Decision**: 对外 `README.md` / `README.zh-CN.md` 改写为作者第一人称痛点叙事，补齐高清 UI 截图、徽章、GitHub Topics、npm keywords 与 `CHANGELOG.md`；清理原型 HTML 与内部施工痕迹，npm 发布走 Trusted Publishing（OIDC）。
- **Reason**: 让外部开发者在 10 秒内理解产品价值并建立信任，提升 GitHub、npm 与 Agent Skills 生态的自然转化率。
- **Linked Task**: `P7.1`, `P7.2`, `P7.3`

### DEC-007 | 2026-11-30 | 顶栏命令中心、导航联动与日常交互闭环规范
- **Decision**: 图形化命令中心置于顶栏全局入口；左上角菜单按钮支持桌面/移动端收起侧栏；切换视图时自动收起无脏数据抽屉（有脏数据则内联提示）；从任务跳转 DEC/文档时提供返回来源视图按钮；「已同步」升级为可点击只读刷新与切页自动同步；任务行圆圈一键完成、胶囊切 5 状态，并补齐 Ctrl+S/禁换行/自动聚焦/新增自动展开高亮与缺失文档友好空态。
- **Reason**: 消除假装饰与跨视图错位，打通「浏览→详情→关联决策→返回」与「AI CLI 改盘→网页自动刷新」的完整人机交互闭环。
- **Linked Task**: `P6.2`, `P6.4`, `P6.5`

### DEC-008 | 2026-12-01 | 待审查状态与人工批量审查交接
- **Decision**: 增加非终态 `review`；其任务计入未完成进度、不进入 `next` 且不解锁依赖；Focus 支持多选并复制任务信息与文档引用供外部 AI 审查，结论由人逐项应用。
- **Reason**: 建立可重复的人工审查交接，同时保持本地运行、不接模型 API 且不扩展任务历史数据结构。
- **Linked Task**: `P6.6`

### DEC-009 | 2026-12-02 | 不承载需求拆解；通用导入协议、体检、并发防覆盖与冷热归档
- **Decision**: `slim-pm` 不承载复杂需求拆解；第三方对接统一通过 `import`（Markdown 复选框清单 / 极简 JSON 数组，不做产品专用适配器）；新增 `doctor` 体检、乐观并发防覆盖（`updatedAt` 校验 + 可选 `assignee`）及冷热双文件归档（`tasks.json` 存活跃阶段供 AI 精简读取，`archive.json` 存归档阶段供 UI 完整展示与追溯）。
- **Reason**: 守住零依赖与省 Token 边界，防止多 AI 并发覆盖，同时兼容任意外部规划工具且保证历史任务在 UI 不断链。
- **Linked Task**: `P8.1`, `P8.2`, `P8.3`, `P8.4`
- **Approved By**: @zevsol · Antigravity

### DEC-010 | 2026-12-02 | Single-trunk GitHub Flow, AGENTS.md contract & local prototype retention
- **Decision**: Adopt single-trunk `main` GitHub Flow (`CONTRIBUTING.md`, PR/Issue templates, `.gitattributes` LF lock), add `AGENTS.md` (+ `CLAUDE.md` pointer) enforcing task-first branching and architectural guardrails for all AI agents, and keep `docs/*.html` prototypes locally via `.gitignore` without committing them to the repo.
- **Reason**: Keeps `main` releasable and prevents multi-agent conflicts or unguarded direct edits while preserving local design traceability.
- **Linked Task**: `P4.6`, `P4.7`

### DEC-011 | 2026-12-02 | AI default handoff to `review` status (human-gated `done`)
- **Decision**: Standardize AI task handoff as `todo -> doing -> review -> done`: AI agents mark verified work `review` (never `done` unilaterally), while `done` is applied only after human review/PR approval or explicit user authorization. Sync this rule across `AGENTS.md`, `SKILL.md`, `overview.md`, and the Web UI `Next AI prompt` generator.
- **Reason**: Prevents AI agents from self-closing tasks or prematurely unlocking dependent tasks before human verification, completing the `DEC-008` review loop.
- **Linked Task**: `P4.8`

### DEC-012 | 2026-12-02 | Web UI 体验规整：决策派生状态与 Supersedes、三栏文档及上下文操作栏
- **Decision**: 保持 `decisions.md` append-only，决策状态采用关联任务自动派生 + 可选 `Supersedes: DEC-XXX` 反向标旧（方案 A+B），底角展示 `日期 · @actor`；项目文档升级为三栏（左分组目录树含行数护栏 + 中阅读区 + 右大纲 TOC）；按视图规整顶部主按钮、消除滚动条跳动、统一抽屉/弹窗选择器并瘦身命令中心接入 `doctor`。
- **Reason**: 消除切页跳动、视图错位与信息重复，在不破坏零依赖与单一真相源前提下显著提升日常人机协作顺手度。
- **Linked Task**: `P9.1`, `P9.2`, `P9.3`, `P9.4`, `P9.5`
- **Approved By**: @zevsol

### DEC-013 | 2026-12-02 | 单包 npm (`slim-pm`) + `skills/slim-pm/` 单一真源目录与发布排期防冲突
- **Decision**: 锁定无作用域单包名 `slim-pm`；将运行时资产（`SKILL.md`、`scripts/pm.mjs`、`resources/`）收口至 `skills/slim-pm/` 同时兼容 `npm` 与 `npx skills add`，根目录保留 2 行转发垫片 `scripts/pm.mjs`（不入 npm 包）；目录收口、Skill 触发词升级与公开文档/截图/OIDC 发布统一排在 `P8`/`P9` 之后执行。
- **Reason**: 兼顾 `npx slim-pm` 短命令体验与 `npx skills add` 目录边界洁净，同时避免文件搬家与 `P8`/`P9` 开发冲突及文档/截图返工。
- **Linked Task**: `P7.4`, `P7.5`, `P7.1`, `P7.2`, `P7.3`

### DEC-014 | 2026-12-02 | 结构化批量拆分与独立软删除体系（与 dropped 分离）
- **Decision**: 重设计叶子任务拆分为逐行结构化预览弹窗（默认 2 行、实时编号、粘贴清单解析、可选继承标签/优先级、前端防呆）；将默认删除改为独立逻辑删除（`deletedAt`/`deletedReason`/`deletedByParent`，保留原 `status` 供恢复，与 `dropped` 分离），列表采用原位删除线留痕样式，点开为冻结只读明细并保留次级「彻底删除」与 CLI `remove --purge` / `restore`。
- **Reason**: 消除空白文本框拆分黑盒与误报错，避免误删不可逆且防止软删污染 AI 上下文，同时保持业务放弃（`dropped`）与误删回收语义清晰。
- **Linked Task**: `P9.6`, `P9.7`

### DEC-015 | 2026-12-03 | 任务级时间戳与 Web UI 外部变更手动刷新提示（含 NEW 标记）
- **Decision**: 为 `tasks.json` 节点新增可选 `createdAt`/`updatedAt`（仅更新自身、旧任务缺省不造假、`next --json` 不输出以省 Token，抽屉展示完整时间、列表行轻度显示相对更新时间）；Web UI 轮询检测到磁盘任务变更时改为顶部摘要横幅（`+新增/~更新/-删除` + 新增 ID）等用户点刷新再渲染，刷新后为新增任务挂持续 `NEW` 徽章并支持跳转定位，同时结合 `localStorage` 静默标出关闭页面期间的新增任务。
- **Reason**: 让人工清楚感知 AI 每次写入了哪些新任务与何时更新，避免 5 秒静默刷新打断阅读，同时守住零依赖与 AI 上下文省 Token 边界。
- **Linked Task**: `P9.8`
- **Approved By**: @zevsol

### DEC-016 | 2026-12-04 | Web UI 三层统一状态提示与操作反馈体系（L1 就地微反馈 / L2 Top-Layer 语义 Toast / L3 静默同步）
- **Decision**: 重构全站反馈为三层体系：L1 详情抽屉保存按钮升级为 4 态（无改动禁用→未保存琥珀药丸→保存中防连点→原地绿色 `✓ 已保存` 1.5s），全站异步提交统一防连点、复制按钮就地短变 `✓`；L2 升级为顶部居中 4 语义图标 Toast 栈（最多 3 条、悬停暂停、含撤销动作插槽、`popover="manual"` 穿透 `<dialog>` Top Layer）；L3 顶栏 5 秒静默轮询不再闪「同步中」并统一表单内联报错自动清除。
- **Reason**: 彻底解决保存与复制无感知、Toast 远离视线且被弹窗遮挡及轮询闪烁噪点，并为 `P9.4`/`P9.5`/`P9.7`/`P9.8` 提供统一前端反馈底座避免返工。
- **Linked Task**: `P9.9`
- **Approved By**: @zevsol

### DEC-017 | 2026-12-04 | 顶部双卡升级为「AI 派活台 + 双层卡点雷达」（含多条浮层与下游解锁诊断）
- **Decision**: 将顶部 `#metricsGrid` 排除 `stages/markmap` 后升级为对称双行动雷达：左卡展示头号推荐任务 + 「共 N 项可执行」浮层与一键复制 AI 派活提示词（无可执行时区分完工/待审卡口/全阻塞 3 态）；右卡识别「硬阻塞 `blocked` + 锁住下游依赖的 `review` 审批卡口（含解锁数）」，1 条直开抽屉、`>=2` 条展开分组浮层并附列表筛选入口。
- **Reason**: 让开发者在 3 秒内既能向多 Agent 并行派活，又能一次看清全部硬阻塞与人工审批瓶颈，消除单条截断与重复噪点。
- **Linked Task**: `P9.10`
- **Approved By**: @zevsol

### DEC-018 | 2026-12-05 | 前端零构建原生 ESM + CSS 模块拆分与浏览器 Favicon / 动态标题规范
- **Decision**: 保持零依赖、零 `node_modules`、零构建器以兼容 `npm` / `npx github:` / `npx skills add` / `slim-pm install` 四渠道开箱即跑；将 `resources/ui.html` 拆分为 HTML 骨架 + `resources/ui/styles/*.css` + `resources/ui/js/*.js` 原生模块，由 `server.mjs` 安全托管 `/assets/ui/*` 并递归复制 `resources/`；同时复用 `logo.svg` 补齐 `<link rel="icon">`、`/favicon.ico` & `/favicon.svg` 零 404 路由与 `<项目名> · slim-pm` 动态标题。
- **Reason**: 消除近 5,000 行单文件前端的 Token 浪费与多 worktree 并发冲突，让后续 `P9.2~P9.10` 在干净小模块中推进，并提升多项目本地控制台辨识度。
- **Linked Task**: `P8.7`, `P9.11`
- **Approved By**: @zevsol

### DEC-019 | 2026-12-05 | 紧急全局架构审视、全球+国产 Agent 生效环境透视、Stitch 全站视觉换代与研发排期重构
- **Decision**: 在 `P7` 首版发布前一步到位纳入：1) `P8.9` `[P0]` 全局架构与全量需求总审视作为唯一总闸；2) 声明式注册表驱动的 L1 项目生效 Agent 环境透视（覆盖全球+国产 13 大主流官方配置，默认合并项目+全局且支持切仅项目内、`realpath` 软链去重、100% 只读与服务端强制脱敏，含 `agents` CLI、`doctor` 联动与专属 UI 页）；3) 基于 Stitch 原型的全站视觉换代与三分区壳层重塑（`P9.12`）作为 `P9`/`P8.4` 统一底座；4) 针对 dogfooding 痛点新增拓扑波次（Wave）、计划顺序体检与批量依赖编排（`P8.11`/`P9.14`），并修正 `P8.4`/`P10.1` 依赖序防抢跑。
- **Reason**: 提前消除多任务并行改写 Schema 与旧壳返工风险，把 `slim-pm` 首版打磨为「项目管理 + Doc Guard + Agent 上下文透视 + 拓扑编排」的零依赖完整闭环。
- **Linked Task**: `P8.9`, `P8.10`, `P8.11`, `P9.12`, `P9.13`, `P9.14`
- **Approved By**: @zevsol

### DEC-020 | 2026-12-07 | 架构契约、ID 永不复用、多文档引用、Notes 治理与本地未提交验收硬刹车
- **Decision**: 新增 `docs/project/architecture.md`（<= 150 行）作为契约、锁定 ID 永不复用（`purgedIds[]` + 热/冷扫描）、Schema 5 项裁决与 `P9.8 → P9.7 → P8.4` 串行、`L1` 导出纯检查函数由 `L2 doctor` 静态汇集；`doc` 向后兼容升级为 `string | string[]`（上限 5 条，主文档+`+N`、按前缀自动分色胶囊，落于 `P9.4`）；`notes/` 磁盘保持扁平并结合 `P9.3` 按阶段/活跃态虚拟分组与归档清理；全仓确立默认本地未提交验收硬刹车并在 `P9.10` AI 派活台加 `localStorage` 3 档停止线闸门 + Plan 开关。
- **Reason**: 消除并发改 Schema、循环分层、单文档覆盖、老笔记堆积及未经本地审阅自动提交/开 PR 的风险，且不增加 AI 上下文负担。
- **Linked Task**: `P8.9`, `P8.5`, `P8.4`, `P9.3`, `P9.4`, `P9.7`, `P9.8`, `P9.10`
- **Approved By**: @zevsol

### DEC-021 | 2026-12-07 | Backend module packaging and verification
- **Decision**: Keep `scripts/pm.mjs` as the CLI entry and distribute `scripts/` through npm and portable Skill installs. Allow Markmap to use shared L0 helpers and record the one-way same-layer composition edges in the architecture contract.
- **Reason**: Keep the CLI usable from either distribution and apply the same full-module syntax check locally, in CI, and before publishing.
- **Linked Task**: `P8.5`

### DEC-022 | 2026-12-07 | Native Web UI module boundaries and verification
- **Decision**: The Web UI uses a single native ESM entry and local CSS, with one-way frontend layers and component-owned templates. Project data, navigation and drafts each have an owner. The entry wires named actions across components. Check static imports, dependency cycles and module size in `npm run check`.
- **Reason**: Preserve existing interactions and portable installation while giving the P9 tasks independent shell, view and component boundaries.
- **Linked Task**: `P8.7`

### DEC-023 | 2026-12-10 | Task schema compatibility and local writes
- **Decision**: Keep schema v1 and accept versionless ledgers. Reject newer schemas before writes. Preserve existing `tasks.json` and `updatedAt` on ordinary `init` and `build`, writing `roadmap.markmap.md` only when missing or stale.
- **Reason**: Avoid dirty diffs and spurious optimistic-lock conflicts from read/sync commands. Use same-directory atomic replacement with bounded Windows retries for individual files and retain the existing `updatedAt` conflict check.
- **Linked Task**: `P8.17`

### DEC-024 | 2026-12-16 | Long-form project reports
- **Decision**: Store investigations and architecture reviews in optional `reports/*.md` without a line cap. Keep task link checks and workspace boundaries. Agents read only named or explicitly referenced reports.
- **Reason**: Preserve the 80-line overview and 50-line task notes while keeping detailed evidence available on demand.
- **Linked Task**: `P8.26`


### DEC-025 | 2026-12-16 | Switch `install` to Route X thin `SKILL.md` (no portable runtime copies)
- **Decision**: Refactor `slim-pm install` so `agents` and `claude` install only a thin `SKILL.md` (unifying with Cursor `.mdc`), stop copying `scripts/` and `resources/`, normalize `<skill-dir>/scripts/pm.mjs` to `npx slim-pm`, warn on legacy portable copies, and safely remove non-symlink legacy directories on `--force`. (`Supersedes: DEC-002, DEC-013` portable-copy strategy.)
- **Reason**: Eliminates 71-file workspace bloat and version drift between the npm CLI and copied skill runtimes, keeping one execution source of truth and simplifying `P8.25` uninstall and `P7.8` layout cleanup.
- **Linked Task**: `P8.20`, `P8.21`, `P8.25`, `P7.8`


### DEC-026 | 2026-12-17 | Harden `install` path guards and forbid automatic legacy directory deletion
- **Decision**: Revise `DEC-025`'s legacy cleanup policy: `slim-pm install` (including `--force`) must **never** recursively delete existing `scripts/` or `resources/` directories; it only warns on legacy directories/non-directory entries, validates every ancestor directory and target file via `lstatSync` + `realpathSync` (blocking symlinks, Windows Junctions, broken symlinks, and `PACKAGE_ROOT` overlap), and plans all checks before writing. (`Supersedes: DEC-025` `--force` legacy removal clause.)
- **Reason**: Prevents out-of-bounds writes/deletions via ancestor symlinks or junctions, protects user-modified files in unverified directories, and keeps destructive cleanup strictly gated behind `P8.25` managed ownership markers.
- **Linked Task**: `P8.28`, `P8.25`
