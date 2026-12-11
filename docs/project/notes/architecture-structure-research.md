# slim-pm — 项目目录架构调查与标准化研究报告

> **报告性质**：只读架构调查与方案对比研究（非已批准实施规范，未修改任何源码、配置、任务或 Git 状态）
> **基线日期**：2026-12-11
> **工作区基线**：`d:\Workspace\Lab\slim-pm`（当前分支 `main`，含未入库本地工作树 `.worktrees/p8-17/`、本地原型 `docs/{decisions,foucs,tag}.html` 及 `.qoder/settings.local.json`）

---

## 1. 执行摘要

本报告从**本地仓库代码实态**、**Node.js / npm / Agent Skills 官方规范**及 **6 个同类开源项目实践**三个维度，对 `slim-pm` 当前目录架构进行完整审计，并提出 4 种实质不同的候选架构方案。

### 核心问题结论摘要

1. **`slim-pm` 目前属于什么类型的 Node.js 产品？**
   `slim-pm` 既不是传统的 Web 应用，也不是提供 `import` SDK 的库包（`package.json` 未定义 `main` 或 `exports`），而是一个**“双通道分发（npm CLI + 便携 Agent Skill）的自包含、零依赖、零构建 Node.js CLI + 本地微 Web 控制台 + 文档模板运行时包”**。其最特殊的工程约束在于：**运行时源码不仅随 npm tarball 分发，还必须由内置安装器（或第三方 `npx skills add`）原封不动复制到任意非 Node / CommonJS 业务仓库中独立运行**。
2. **Node.js / npm 生态对这类产品有哪些成熟惯例？**
   - Node.js 与 npm 官方**仅对 `package.json` 元数据（`type`、`bin`、`files`、`exports`、`imports`）、ESM 解析规则及跨平台 shebang 有强制规范**；`bin/`、`src/`、`lib/`、`public/`、`templates/` 全部属于**社区或特定框架惯例**，并非官方标准。
   - 在 Agent Skills 生态（`agentskills.io` 开放规范、`vercel-labs/skills`、`anthropics/skills`），`skills/<skill-name>/{SKILL.md, scripts/, assets/, references/}` 已成为主流的多资产自包含 Skill 目录规范。
3. **当前目录结构哪些地方合理，哪些地方存在真实问题？**
   - **已证明合理之处**：前后端已完成单向无环分层（后端 `scripts/` 12 文件 2,635 行；前端 `resources/ui/js/` 44 文件 4,680 行 + `styles/` 9 文件 793 行）；前端拥有 `tools/check.mjs` 自动化分层/无环/行数门禁；后端坚持 `.mjs` 扩展名，天然免疫“便携拷贝到无 `type: module` 的业务项目时 ESM 失效”的风险；核心逻辑在 CLI 与 HTTP Server 间实现单源共享。
   - **真实存在的问题**：
     1. **Skill 边界与仓库根目录耦合**：`SKILL.md` 位于仓库根目录，与 `docs/`、`test/`、`tools/`、`AGENTS.md` 混处，导致 `npx skills add` 等第三方发现器容易将整个仓库误识别为 Skill 或引入无关资产边界歧义（已立项 `DEC-013` / `P7.4`）。
     2. **包根与运行时根耦合及版本漂移**：`scripts/lib/fs-paths.mjs:7-24` 将 `PACKAGE_ROOT` 写死为 `path.resolve(__dirname, "../..")`，既用于寻址 `resources/`，又用于读 `package.json` 版本号；当便携拷贝或未来迁移目录后，独立副本缺少 `package.json` 会回退到硬编码 `FALLBACK_VERSION = "0.1.0"`（已立项 `P8.6` / `LCA-02` / `LCA-03`）。
     3. **`resources/` 内部职责混杂**：同时承载项目初始化模板（`*.template.*`）、品牌资产（`logo.svg`）和 Web UI 运行时代码（`ui.html`、`ui/styles/`、`ui/js/`），且 `ui.html` 与 `logo.svg` 散落顶层而前端样式/脚本在 `ui/` 子目录。
     4. **前后端检查门禁与测试卫生不对称**：`tools/check.mjs` 仅对前端做了分层/无环/行数校验，对后端仅运行 `node --check`（当前 `server.mjs` 已达 426 行，超过 400 行软阈值且内部调用 `fail()` 导致进程退出）；`test/helpers.mjs` 被 `node --test` 当作测试套件执行计数；对外 `README.md` / `README.zh-CN.md` 的目录树仍停留在单文件 `pm.mjs` 时期。
     5. **长篇研究/审查文档与 `notes/*.md <= 50` 护栏存在归属冲突**：`docs/project/notes/` 受 `doctor` `doc-line-caps` 硬约束（<= 50 行），而 `slim-pm-lifecycle-architecture-review.md` 放在 `docs/project/` 根部，本次交付报告按要求置于 `docs/project/notes/architecture-structure-research.md` 会直接触发 `doctor` 警告。
4. **有哪些不同的架构组织方式？**
   本报告提出 4 种实质不同的候选方案：**方案 A（根目录扁平加固型）**、**方案 B（`skills/slim-pm/` 单一便携运行时收口型）**、**方案 C（经典 Node.js `bin/` + `src/` + `web/` + `templates/` 应用分层型）**、**方案 D（核心域与多分发载体解耦型）**。
5. **长期维护成本与迁移风险**：
   短期最大的迁移风险并非技术难度，而是**时机冲突**——当前 `P8`/`P9` 多条波次任务（`P9.12`、`P8.6`、`P8.10`、`P8.11`、`P8.4`）均密集编辑 `scripts/lib/` 与 `resources/ui/`，且已有本地 `.worktrees/p8-17/` 并行分支，在 `P8`/`P9` 合拢前搬移目录会引发高额合并冲突与测试路径重改成本（~50+ 处路径/导入引用）。
6. **必须由项目所有者拍板的决策**：
   包括是否采用 `bin/` 与 `src/`、`resources/` vs `assets/` vs `web/`、便携 Skill 是否必须内嵌全量 Web UI、`DEC-013`/`P7.4` 收口时机与命名、以及 `docs/project/` 长文档归属与 `P11.5`/`P11.6` 边界（完整清单见第 11 节）。

---

## 2. 当前目录结构完整审计

### 2.1 工作区现状核验

在只读审计中观测到以下本地真实状态：

- **Git 分支与本地工作树**：`.git/HEAD` 指向 `refs/heads/main`；本地存在已忽略的 `.worktrees/p8-17/` 并行工作树，以及 `.gitignore` 排除的本地设计原型 `docs/decisions.html`、`docs/foucs.html`、`docs/tag.html` 与 `.qoder/settings.local.json`。
- **任务进度基线**：`node scripts/pm.mjs next --json` 报告 `progress: "66/112"`，`readyCount: 10`，首推就绪任务为 `P9.12`。
- **基线验证实测**（写入本报告前）：
  - `node tools/check.mjs`：通过（退出码 0）。
  - `node --test`：67 项用例全部通过（67/67，`duration_ms ~7583ms`；`test/helpers.mjs` 被 `node --test` 计为 1 项通过文件）。
  - `node scripts/pm.mjs doctor`：5 项检查全部通过（0 errors，0 warnings）。
  - 注：`npm.cmd pack --dry-run` 在当前 Windows 沙盒环境下因 npm `cacache` 临时目录重命名权限问题（`EEXIST -4094` / `EPERM`）未能完成执行；包清单计数由 `package.json` 的 `"files"` 白名单与本地文件枚举交叉核对得出。

### 2.2 完整本地目录树（不含 `.git/`、`.worktrees/`、`node_modules/`）

```text
slim-pm/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/
│       ├── ci.yml                         # Ubuntu/Windows × Node 18/20/22: check, test, pack dry-run
│       └── publish.yml                    # Tag v* 触发 OIDC + NPM_TOKEN 发布
├── .qoder/                                # [gitignored] 本地工具配置
│   └── settings.local.json
├── docs/
│   ├── decisions.html                     # [gitignored] 本地 Stitch/HTML 原型
│   ├── foucs.html                         # [gitignored] 本地原型（原文件名拼写即如此）
│   ├── tag.html                           # [gitignored] 本地原型
│   └── project/                           # Dogfooding 项目自身管理账本（不入 npm 包）
│       ├── architecture.md                # 135 行，<= 150 行契约
│       ├── decisions.md                   # 133 行，append-only ADR (DEC-001 ~ DEC-022)
│       ├── overview.md                    # 46 行，<= 80 行总览
│       ├── roadmap.markmap.md             # 43,614 B，自动派生脑图
│       ├── slim-pm-lifecycle-architecture-review.md  # 417 行，生命周期审查报告
│       ├── tasks.json                     # 64,236 B，单一任务真相源
│       └── notes/                         # 21 份任务笔记（写入本报告前每份 12–37 行）
├── resources/                             # 58 文件：混放模板、品牌资产与 Web UI 运行时
│   ├── decisions.template.md              # [初始化模板] 819 B
│   ├── overview.template.md               # [初始化模板] 1,532 B
│   ├── tasks.template.json                # [初始化模板] 781 B
│   ├── logo.svg                           # [品牌/UI静态资产] 888 B
│   ├── ui.html                            # [Web UI HTML 壳层] 122 行
│   └── ui/
│       ├── styles/                        # 9 个 CSS 文件，合计 793 行
│       │   ├── tokens.css                 # 76 行
│       │   ├── layout.css                 # 206 行
│       │   ├── components.css             # 90 行
│       │   ├── tasks.css                  # 138 行
│       │   ├── decisions.css              # 61 行
│       │   ├── docs.css                   # 18 行
│       │   ├── drawer.css                 # 91 行
│       │   ├── dialogs.css                # 31 行
│       │   └── command-center.css         # 82 行
│       └── js/                            # 44 个浏览器 Native ESM 模块，合计 4,680 行
│           ├── app.js                     # L4 组合根（210 行）
│           ├── actions.js                 # L4 导航协调（129 行）
│           ├── task-actions.js            # L4 写操作协调（103 行）
│           ├── shell.js, sidebar.js, filters.js, metrics.js   # L3 壳层（32–179 行）
│           ├── drawer.js, modals.js, command-center.js        # L3 复合组件入口（59–184 行）
│           ├── base/                      # L0 7 文件（cli-text, constants, escape, i18n, icons, messages-*）
│           ├── model/                     # L1 6 文件（api, preferences, project, selectors, sync, workspace）
│           ├── shared/                    # L2 5 文件（dialog, dom, feedback, markdown, task-row）
│           ├── views/                     # L3 7 文件（by-tag, decisions, docs, focus, markmap, stage-card, stages）
│           ├── drawer/                    # L3 2 文件（form, template）
│           ├── modals/                    # L3 3 文件（decision, task-forms, task-pickers）
│           └── commands/                  # L3 4 文件（query-commands, setup-commands, task-commands, template）
├── scripts/                               # 12 文件，合计 2,635 行：Node.js 运行时 CLI + Server
│   ├── pm.mjs                             # 5 行，npm bin 入口与执行入口
│   └── lib/
│       ├── util.mjs                       # L0: 常量、flags 解析、规范化与 fail()（162 行）
│       ├── fs-paths.mjs                   # L0: PACKAGE_ROOT/RESOURCES_DIR/路径安全/原子写（64 行）
│       ├── tasks-core.mjs                 # L1a: 数据校验、树构建、就绪调度与版本校验（354 行）
│       ├── markmap.mjs                    # L1b: Markmap 渲染与同步检查（106 行）
│       ├── docs.mjs                       # L1b: decisions 解析/追加、doc 读取与 Doc Guard 检查（368 行）
│       ├── tasks-ops.mjs                  # L1c: init 与任务 CRUD 写盘（304 行）
│       ├── import.mjs                     # L1c: Markdown/JSON 通用导入（212 行）
│       ├── doctor.mjs                     # L2: 只读体检聚合器（34 行）
│       ├── install.mjs                    # L2: Skill 与 Cursor 规则安装器（257 行）
│       ├── server.mjs                     # L2: 本地 HTTP Server + CSRF + 静态资源 + API（426 行）
│       └── cli.mjs                        # L2: CLI 命令分发与帮助/树打印（343 行）
├── test/                                  # 9 文件，合计 2,553 行（node --test）
│   ├── helpers.mjs                        # 测试夹具（132 行，也会被 node --test 直接运行）
│   ├── check.test.mjs                     # 前端检查器单测（64 行）
│   ├── doctor.test.mjs                    # doctor 命令单测（171 行）
│   ├── import.test.mjs                    # import 命令单测（357 行）
│   ├── install.test.mjs                   # install 与便携 Skill 运行验证（156 行）
│   ├── server.test.mjs                    # HTTP API / CSRF / 静态安全测试（553 行）
│   ├── tasks.test.mjs                     # 核心 CRUD / 并发 / 依赖校验测试（395 行）
│   ├── ui-modules.test.mjs                # 前端 L0–L4 模块行为测试（447 行）
│   └── ui.test.mjs                        # 前端模板/视图/CSS 契约与安全扫描（331 行）
├── tools/
│   └── check.mjs                          # 143 行，后端 --check + 前端 AST/分层/无环/行数门禁
├── AGENTS.md                              # AI 开发协作者规则（不入 npm 包）
├── CLAUDE.md                              # 指向 AGENTS.md 的 Claude 入口指针
├── CONTRIBUTING.md                        # GitHub Flow 与提交规范
├── LICENSE                                # MIT 协议
├── package.json                           # npm 清单（dependencies: {}, bin, files）
├── README.md                              # 对外英文说明
├── README.zh-CN.md                        # 对外中文说明（含滞后单文件描述）
├── SKILL.md                               # 71 行，Agent Skill 元数据与 AI 使用 SOP
├── .gitattributes                         # 强制源码/文档 LF，Windows 脚本 CRLF
└── .gitignore
```

### 2.3 资产性质与分发去向分类矩阵

| 资产类别 | 具体路径 | 进入 Git | 进入 npm tarball（预计 75 文件） | 进入便携 Skill 复制（71 文件/目标） | 生命周期归属 |
| --- | --- | --- | --- | --- | --- |
| **1. CLI/Server 可执行运行时** | `scripts/pm.mjs` + `scripts/lib/*.mjs`（12 文件） | 是 | 是（`"scripts/"` + `"bin"`） | 是（`install.mjs` 递归复制） | 工具运行时代码 |
| **2. Web UI 运行时静态资源** | `resources/ui.html` + `resources/ui/**`（54 文件）+ `resources/logo.svg`（1 文件） | 是 | 是（`"resources/"`） | 是（`install.mjs` 递归复制） | 工具运行时资源 |
| **3. 项目初始化模板** | `resources/{overview,decisions}.template.md`, `resources/tasks.template.json`（3 文件） | 是 | 是（`"resources/"`） | 是（`install.mjs` 递归复制） | `init` 时复制到用户项目 |
| **4. Skill 契约与包元数据** | `SKILL.md` / `package.json` / `README*.md` / `LICENSE` | 是 | 全部 5 项均入包（`package.json` 自动包含） | **仅 `SKILL.md`**（`package.json` 未复制） | 双通道入口与对外声明 |
| **5. 开发、检查与 CI 基建** | `test/**`, `tools/check.mjs`, `.github/**`, `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md` | 是 | **否**（`files` 白名单排除） | **否** | 仅仓库开发期使用 |
| **6. Dogfooding 数据与本地原型** | `docs/project/**`（含本报告）；`docs/*.html`（gitignored） | `docs/project/` 是；`docs/*.html` 否 | **否** | **否** | 仓库自身研发账本 / 本地参考 |

> **关键观察**：当前 `SKILL.md` 是唯一同时横跨 **npm 包**、**便携 Skill 副本**、**Git 仓库根目录** 三重角色的文件，但没有自己的“隔离根文件夹”；而 `package.json` 只进入 npm 包，不进入 `slim-pm install` 复制出来的 `.agents/skills/slim-pm/` 或 `.claude/skills/slim-pm/`。

---

## 3. 当前模块依赖与职责关系

### 3.1 后端依赖有向无环图（`scripts/`）

通过静态扫描全部 `scripts/**/*.mjs` 的 `import` 语句，后端当前严格遵守 `docs/project/architecture.md` §3 定义的 **L2 → L1c → L1b → L1a → L0** 单向依赖规则，**零循环依赖**：

```mermaid
flowchart TD
  PM["scripts/pm.mjs (5L)"] --> CLI["L2: cli.mjs (343L)"]
  PM --> UTIL["L0: util.mjs (162L)"]

  CLI --> SERVER["L2: server.mjs (426L)"]
  CLI --> INSTALL["L2: install.mjs (257L)"]
  CLI --> DOCTOR["L2: doctor.mjs (34L)"]
  CLI --> IMPORT["L1c: import.mjs (212L)"]
  CLI --> OPS["L1c: tasks-ops.mjs (304L)"]
  CLI --> CORE["L1a: tasks-core.mjs (354L)"]
  CLI --> FSP["L0: fs-paths.mjs (64L)"]
  CLI --> UTIL

  SERVER --> INSTALL
  SERVER --> DOCS["L1b: docs.mjs (368L)"]
  SERVER --> OPS
  SERVER --> CORE
  SERVER --> FSP
  SERVER --> UTIL

  INSTALL --> FSP
  INSTALL --> UTIL

  DOCTOR --> DOCS
  DOCTOR --> MARKMAP["L1b: markmap.mjs (106L)"]
  DOCTOR --> CORE
  DOCTOR --> UTIL

  IMPORT --> OPS
  IMPORT --> CORE
  IMPORT --> UTIL

  OPS --> MARKMAP
  OPS --> CORE
  OPS --> FSP
  OPS --> UTIL

  DOCS --> CORE
  DOCS --> FSP
  DOCS --> UTIL

  MARKMAP --> CORE
  MARKMAP --> UTIL

  CORE --> FSP
  CORE --> UTIL
```

> 注：实际代码核验显示 `tasks-core.mjs` 仅导入 `node:fs` 与 `./util.mjs`（未直接导入 `fs-paths.mjs`）。上述图谱中全部实有导入边均已逐文件核实。

**后端职责评估**：
- **核心领域高度复用**：`cli.mjs` 与 `server.mjs` 共用 `tasks-core.mjs`、`tasks-ops.mjs`、`docs.mjs` 与 `install.mjs`，不存在两套业务逻辑。
- **局部职责过载点**：
  - `server.mjs`（426 行）是全后端唯一超过 400 行软阈值的文件，同时承担了 **静态资源路径安全读取**（`readUiAsset`）、**CSRF 校验**（`assertSafePostRequest`）、**HTTP JSON 解析/序列化**（`readJsonBody`、`sendJson`、`serializeTreeForApi`）、**预览状态缓存**（`installPreviews`、`decisionPreviews`）、**路由分发** 与 **端口绑定/错误处理**（甚至在 `server.on("error")` 内直接调用 `fail()` 执行 `process.exit(1)`）。
  - `cli.mjs`（343 行）在一个 `main()` 函数内用连续 `if (cmd === ...)` 分发 13 个命令并内嵌 `printTree`/`printHelp`，后续 `P8.4`、`P8.10`、`P8.11` 接入后极易突破 400–600 行上限。

### 3.2 前端依赖关系与职责分层（`resources/ui/`）

前端通过 `tools/check.mjs`（利用 Node `vm.SourceTextModule` 解析真实 AST `dependencySpecifiers`）强制实施 5 层单向依赖、零动态 `import()`、零绝对/裸模块引用、零循环依赖及 400/600 行限制：

| 层级 | 目录 / 文件 | 数量 | 实际依赖规则（已验证 `tools/check.mjs:13-36`） |
| --- | --- | --- | --- |
| **L0** | `base/{cli-text,constants,escape,i18n,icons,messages-commands,messages-ui}.js` | 7 | 无跨层依赖；仅 `i18n.js` 可同层引入 `messages-*.js` |
| **L1** | `model/{api,preferences,project,selectors,sync,workspace}.js` | 6 | 仅 `selectors.js -> ../base/constants.js`；其余 5 个为纯状态/协议适配器（零内部依赖） |
| **L2** | `shared/{dialog,dom,feedback,markdown,task-row}.js` | 5 | 依赖 L0/L1；允许 L2 任意模块同层引入 `shared/dom.js` |
| **L3** | 壳层 `{shell,sidebar,filters,metrics}.js` + 复合入口 `{drawer,modals,command-center}.js` + `views/*`（7）+ `drawer/*`（2）+ `modals/*`（3）+ `commands/*`（4） | 23 | 仅依赖 L0–L2，及白名单同层入口→子模块（如 `drawer.js -> drawer/*`、`stages.js -> stage-card/markmap`） |
| **L4** | `{app,actions,task-actions}.js` | 3 | `app.js` 作为唯一组合根注入 25 个模块实例；允许 `app.js -> actions/task-actions` |

**CSS 加载顺序依赖**：`resources/ui.html:7-15` 按严格级联顺序引入 9 份原生 CSS（`tokens → layout → components → tasks → decisions → docs → drawer → dialogs → command-center`），且 `test/ui.test.mjs:89-91` 明确断言 `<link rel="stylesheet">` 顺序及与 `resources/ui/styles/` 文件列表完全一致。

### 3.3 测试与工具对目录路径的强耦合点

| 文件 | 硬编码路径 / 假设 | 影响范围 |
| --- | --- | --- |
| `scripts/lib/fs-paths.mjs:7-8,13` | `PACKAGE_ROOT = path.resolve(__dirname, "../..")`，`RESOURCES_DIR = path.resolve(PACKAGE_ROOT, "resources")`，读取 `PACKAGE_ROOT/package.json` | 决定 `resources/`、`package.json` 与便携副本解析 |
| `scripts/lib/install.mjs:8,157` | `scriptsDir = path.join(PACKAGE_ROOT, "scripts")`，`skillSrcPath = path.join(PACKAGE_ROOT, "SKILL.md")` | 决定 Skill 复制源与目录结构 |
| `tools/check.mjs:122-136` | `scripts/pm.mjs`、`scripts/lib/*.mjs`、`resources/ui/js/app.js` | CI 与本地质量门禁 |
| `test/helpers.mjs:10-12` | `REPO_ROOT = ..`、`scripts/pm.mjs`、`package.json` | 全部 CLI 集成测试 |
| `test/install.test.mjs:27-32,78-92` | `REPO_ROOT/resources`、`scripts/lib/`、`resources/ui/js/app.js` | 安装器测试与升级测试 |
| `test/server.test.mjs:27-30,68` | `resources/ui`、`REPO_ROOT/resources/ui/js` | 静态路由测试 |
| `test/ui.test.mjs:6-25` & `test/ui-modules.test.mjs:3-21` | **33 条静态 `import ... from "../resources/ui/js/..."`** | 强依赖根 `package.json` 的 `"type": "module"`，因为前端文件后缀是 `.js` 而非 `.mjs` |

---

## 4. Node.js / npm 及 Agent Skills 官方规范与社区惯例研究

为避免将个人偏好或流行框架（如 Express / Next.js）习惯误当作平台标准，下表明确区分**四级约束**：

| 约束层级 | 含义 | 代表规范 |
| --- | --- | --- |
| **1. 官方强制要求** | 违反将直接导致运行时报错、跨平台失败或发布损坏 | Node ESM 显式扩展名、`.js` 受最近 `package.json` `type` 控制、`bin` 首行 `#!/usr/bin/env node`、POSIX `+x` 权限 |
| **2. 官方推荐实践** | Node.js / npm 文档明确建议的最佳实践 | 使用 `exports` 封装包接口、使用 `files` 白名单替代 `.npmignore`、基于 `import.meta.url` 解析包内资源 |
| **3. 生态 / 社区惯例** | 某特定生态（Node CLI 或 Agent Skills）广泛采用的约定 | Node CLI 用 `bin/` + `lib/`（或 `src/`）；Agent Skills 用 `skills/<name>/{SKILL.md, scripts/, assets/, references/}` |
| **4. 框架 / 个人偏好** | 源自特定框架脚手架或开发者习惯，无通用约束力 | `public/`（Express/Vite 约定）、`views/`、`src/` vs `lib/`、前后端同放 `resources/` |

### 4.1 Node.js ESM 模块组织与解析规则（Official: `nodejs.org/api/packages.html` & `esm.html`）

1. **模块类型判定（`.mjs` vs `.js`）**：
   - `.mjs` 文件**永远被 Node.js 视为 ESM**，无视任何父级 `package.json`（强制规范）。
   - `.js` 文件取决于**向上查找最近一个 `package.json` 的 `"type"` 字段**（`"module"` 为 ESM，缺省或 `"commonjs"` 为 CJS）。
   - **对 `slim-pm` 的硬约束**：当 `slim-pm install` 将脚本复制到用户项目的 `.agents/skills/slim-pm/` 或 `~/.claude/skills/slim-pm/` 时，如果**不复制 `package.json`**，而用户项目本身是 CommonJS（或 Python/Go/Java 无 `package.json` 的项目），那么任何 `.js` 后缀的后端文件都会在 Node.js 执行时按 CJS 解析并立刻抛出 `SyntaxError: Cannot use import statement outside a module`。**因此，后端保留 `.mjs`（或携带独立的 `{"type": "module"}`）是当前双分发模式下的工程刚需，而非个人喜好。**
2. **显式扩展名与目录索引**：Node.js ESM 相对导入必须包含完整文件名与扩展名（如 `./lib/cli.mjs`），不支持省略 `.js`/`.mjs` 或自动解析 `./dir/index.js`。
3. **相对资源寻址（`import.meta.url` vs `import.meta.dirname`）**：
   - `import.meta.dirname` 与 `import.meta.filename` 仅在 **Node.js v20.11.0 / v21.2.0+** 可用。
   - `slim-pm` 的 `engines.node` 为 `">=18"`（且 CI 矩阵包含 Node 18），因此当前 `fs-paths.mjs:5-6` 使用 `fileURLToPath(import.meta.url)` + `path.dirname()` 是官方跨 Node 18/20/22 的正确写法。

### 4.2 npm `package.json`、`bin`、`main` / `exports` / `imports` 与 `files`（Official: `docs.npmjs.com`）

1. **`bin` 入口规范（不强制 `bin/` 目录）**：
   - npm 官方仅要求 `"bin"` 指向包内存在的脚本文件（字符串或 `{ "<cmd>": "<rel-path>" }`），**从未强制要求文件必须放在 `bin/` 目录中**。例如 `slim-pm` 当前 `"bin": { "slim-pm": "./scripts/pm.mjs" }`、`json-server` v1 的 `"bin": { "json-server": "lib/bin.js" }` 均完全合乎规范。
   - **跨平台硬要求**：脚本第一行必须是 `#!/usr/bin/env node`（LF 换行，不可有 BOM 或 CRLF）；在 Windows 下 npm 会据此自动生成 `.cmd` / `.ps1` shim，在 Unix/macOS 下 npm 保留文件可执行权限位（或通过 `chmod +x` 在打包时写入）。
2. **`main`、`exports` 与 `imports` 的适用场景**：
   - **`main` / `exports`**：仅当包打算被外部 JS/TS 代码通过 `import "slim-pm"` 或 `import ".../subpath"` 编程调用时才有意义。配置 `"exports"` 后会开启**强封装**，未列出的内部路径外部无法导入（`ERR_PACKAGE_PATH_NOT_EXPORTED`）。注意：npm 官方规范明确 `"exports"` **不会**自动把目标文件加入打包范围，仍须包含在 `"files"` 中。
   - **`imports`（Subpath Imports，如 `#core/*`）**：用于包内部路径别名，但**强依赖最近父级 `package.json`**。若便携 Skill 副本不含 `package.json`，使用 `#...` 内部别名会直接导致 `ERR_PACKAGE_IMPORT_NOT_DEFINED` 崩溃。
   - **对 `slim-pm` 的结论**：只要 `slim-pm` 的定位是 CLI + Web UI + Skill 而非供第三方 `npm install` 引用的库 SDK，就没有必要引入 `main`/`exports`；而在便携 Skill 副本仍无 `package.json` 的前提下，**绝对不能**在运行时代码中引入 `"imports"`（`#...`）别名。
3. **`files` 白名单与自动包含项**：
   - npm 官方保证以下内容**即使未写入 `"files"` 也会被强制打包**：`package.json`、`README*`、`LICENSE`/`LICENCE`、`"main"` 指向的文件、`"bin"` 指向的文件。
   - 其余目录若采用 `"files"` 白名单（而非黑名单 `.npmignore`），是最安全的防泄漏实践。

### 4.3 CLI + Server、无构建前端与 Agent Skills 生态惯例

1. **CLI 与 HTTP Server 共存惯例**：成熟 Node 工具普遍让 CLI 入口层保持极薄（仅做参数解析、日志与 `process.exitCode` 控制），而 Server 模块导出工厂函数（返回 `server` 实例或 `Promise<port>`），不在底层监听错误回调里直接 `process.exit`。
2. **无构建 Native ESM 前端惯例**：
   - 浏览器加载 `<script type="module" src="/assets/ui/js/app.js">` 时**完全无视 `package.json`**，只认 HTTP 响应头 `Content-Type: application/javascript; charset=utf-8`（受 `X-Content-Type-Options: nosniff` 保护时尤为严格）与带 `.js` 扩展名的相对 URL。
   - **常见误区澄清**：`public/` 并非 Node.js 官方标准目录，而是 Express/Vite/Next.js 等 Web 框架“将该目录内文件**原样不经处理地映射到 URL 根路径 `/`**”的约定。当入口 HTML 需要服务端动态注入运行时参数（如 `slim-pm` 注入 `data-csrf` 与 `data-default-lang`）时，将含模板占位符的 HTML 放入 `public/` 反而容易引发语义误解。
3. **Agent Skills 规范（`agentskills.io`、`vercel-labs/skills`、`anthropics/skills`）**：
   - `agentskills.io/specification` 定义的标准 Skill 目录结构为：
     ```text
     <skill-name>/
     ├── SKILL.md       # 必需：YAML frontmatter (name, description, compatibility...) + 指令正文
     ├── scripts/       # 可选：确定性可执行脚本
     ├── references/    # 可选：按需加载的参考文档（Progressive Disclosure）
     └── assets/        # 可选：模板、Schema、图片等静态资产
     ```
   - `vercel-labs/skills`（`npx skills add <owner>/<repo>`）在扫描 GitHub 仓库时，会优先检查仓库根目录 `SKILL.md` 及 `skills/`、`.agents/skills/`、`.claude/skills/` 等约定路径，然后把命中的 **Skill 文件夹整体复制或软链**到用户的 `.agents/skills/<name>/` 并写入 `skills-lock.json`。
   - **重要影响**：当 `SKILL.md` 放在仓库根目录时，第三方安装器容易把仓库根目录整体视作 Skill 边界（甚至需要单独过滤测试/开发文件）；而将其收口至 `skills/slim-pm/` 时，目录边界与 `agentskills.io` 规范天然对齐。

---

## 5. 同类开源项目对比

为确保对比扎实且具有可迁移性，选取 **6 个**覆盖不同组合形态的真实开源项目进行分析（包含 Node.js CLI+Server、零构建/轻构建静态前端、模板脚手架及 Agent Skills 生态标准仓）：

### 5.1 项目逐项结构分析

#### 1) `typicode/json-server`（v1+ ESM，CLI + 本地 HTTP Server + HTML 模板视图）

```text
json-server/
├── src/
│   ├── bin.ts              # CLI 参数解析与入口
│   ├── app.ts              # HTTP 服务与路由
│   ├── service.ts          # 数据服务层
│   ├── observer.ts         # 文件监听
│   └── *.test.ts           # 测试与源码同置
├── lib/                    # tsc 编译产出（发布物）
├── views/                  # 控制台页面 HTML 模板
├── schema.json
└── package.json            # "type": "module", "bin": { "json-server": "lib/bin.js" }, "files": ["lib", "views", "schema.json"]
```
- **参考价值**：即使提供 CLI，也**未设顶层 `bin/` 目录**，而是直接通过 `"bin"` 指向编译目录下的 `lib/bin.js`；将服务端渲染/派发的 HTML 独立放入 `views/`，而非混入代码目录或叫 `public/`。

#### 2) `http-party/http-server`（经典零构建风格 Node.js CLI + 本地静态服务器）

```text
http-server/
├── bin/
│   └── http-server         # #!/usr/bin/env node，CLI 参数解析
├── lib/
│   ├── http-server.js      # 核心服务器工厂（可被 require 编程调用）
│   └── core/               # 请求处理、目录列表、压缩等核心模块
├── public/                 # 默认兜底静态托管根目录（index.html, 404.html）
├── test/
└── package.json            # "bin": { "http-server": "bin/http-server" }
```
- **参考价值**：典型 `bin/ + lib/ + public/` 分层。注意其之所以叫 `public/`，是因为该工具的核心产品行为就是把 `./public` 作为 HTTP 文档根目录原样暴露；`bin/` 与 `lib/` 分离也使其核心可被独立测试与编程调用。

#### 3) `webpro/reveal-md`（Node.js CLI + 本地 Server + 静态前端 + HTML 模板）

```text
reveal-md/
├── bin/
│   └── reveal-md.js        # CLI 入口
├── lib/                    # Markdown 解析、Express Server、静态站点导出
├── static/                 # 运行时前端静态资产（图标、辅助样式等）
├── template/               # HTML 渲染模板（reveal.html 等）
├── test/
└── package.json
```
- **参考价值**：与 `slim-pm` 高度相似的是它同时拥有**“运行期 Web 静态资产”**与**“模板文件”**。它明确将二者拆为 `static/` 与 `template/`，避免了静态资产与模板混放在同一个扁平目录下。

#### 4) `docsifyjs/docsify-cli`（Node.js CLI + Local Preview Server + `init` 脚手架模板）

```text
docsify-cli/
├── bin/
│   └── docsify             # CLI 命令分发入口
├── lib/
│   └── commands/           # init, serve, generate 等命令实现
├── template/               # docsify init 复制到用户项目的脚手架模板（index.html, README.md, .nojekyll）
├── test/
└── package.json
```
- **参考价值**：极清晰地展示了**“初始化脚手架模板（`template/`）”属于 `init` 命令的输入资产**，与运行时服务逻辑（`lib/`）明确分离。

#### 5) `Fission-AI/OpenSpec`（`@fission-ai/openspec` — AI Coding Agent 工作流 CLI + 多 Agent 适配器 + 模板）

```text
OpenSpec/
├── bin/
│   └── openspec.js         # 打包后调用 dist/ 的薄 CLI 入口
├── src/
│   ├── commands/           # CLI 命令层
│   ├── core/
│   │   ├── templates/      # 内置工作流/Skill 文本模板
│   │   ├── command-generation/adapters/  # Claude Code / Cursor / OpenCode 等适配器
│   │   ├── validation/     # 规范校验
│   │   └── store/          # 多仓存储管理
│   ├── utils/
│   └── index.ts            # 编程导出入口
├── schemas/                # 内置默认 spec-driven 模板 Schema
├── test/
└── package.json            # "bin": { "openspec": "./bin/openspec.js" }, 发布 dist/ + bin/ + schemas/
```
- **参考价值与差异**：业务领域与 `slim-pm` 最接近（AI 规范驱动 + 多 Agent 适配），其 `src/commands/` + `src/core/` 分层值得借鉴；但它采用 TypeScript 编译链路且主要走 npm CLI 分发，**不承担“整个运行时目录被 `npx skills add` 原样拷贝至无构建环境”的约束**。

#### 6) `anthropics/skills` & `vercel-labs/skills`（Agent Skills 官方与生态分发标准仓）

```text
skills-repo/
├── skills/
│   └── <skill-name>/       # 每个可独立安装/拷贝的 Skill 单元
│       ├── SKILL.md        # 入口元数据 + 指令
│       ├── scripts/        # 自包含执行脚本（不依赖仓库外层路径）
│       ├── assets/         # 模板、Schema、图片等静态资产
│       └── references/     # 按需加载的扩展参考文档
├── tools/ 或 scripts/      # 仓库自身的校验/CI 脚本（不进入单个 Skill 拷贝）
└── README.md / package.json
```
- **参考价值**：这是唯一直接对应 `slim-pm`“Skill 可拷贝安装”形态的生态标准。核心哲学是：**`skills/<name>/` 内部即完整可运行封闭包，严禁向上引用仓库根的 `package.json`、`docs/` 或 `tools/`。**

### 5.2 横向对比矩阵

| 对比维度 | `json-server` v1 | `http-server` | `reveal-md` | `docsify-cli` | `OpenSpec` | `anthropics/skills` | **`slim-pm`（现状）** |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **入口与逻辑划分** | `src/bin.ts` -> `lib/bin.js` | `bin/` -> `lib/` | `bin/` -> `lib/` | `bin/` -> `lib/commands/` | `bin/openspec.js` -> `dist/` | 无 npm bin；`SKILL.md` -> `scripts/` | `scripts/pm.mjs` -> `scripts/lib/cli.mjs` |
| **前端静态资源** | `views/` | `public/` | `static/` | 无内建前端（服务用户目录） | 无 Web UI | `assets/`（可选） | `resources/ui.html` + `resources/ui/` + `resources/logo.svg` |
| **模板资产组织** | `views/` | 无 | `template/` | `template/`（`init` 用） | `schemas/` + `src/core/templates/` | `assets/` | 混放于 `resources/*.template.*` |
| **测试组织** | 与 `src/` 同置（`*.test.ts`） | `test/` | `test/` | `test/` | `test/` | 评估用例（通常在外部或技能内） | `test/*.test.mjs` + `test/helpers.mjs` |
| **运行时资源寻址** | 相对编译后包根 | 相对包/CWD | 相对包根 | 相对包根 | 相对包根 | **相对 Skill 目录自身** | `PACKAGE_ROOT = resolve(__dirname, "../..")` |
| **npm 发布策略** | `files: ["lib","views","schema.json"]` | 传统发布/忽略规则 | 发布 `bin/lib/static/template` | 发布 `bin/lib/template` | 发布 `dist/bin/schemas` | 通常不发 npm 或仅发 cli | `files: ["SKILL.md","README*","LICENSE","scripts/","resources/"]` |
| **安装后独立运行** | 依赖 npm `node_modules` | 依赖 npm `node_modules` | 依赖 npm `node_modules` | 依赖 npm `node_modules` | 依赖 npm `node_modules` | **零依赖目录拷贝即可独立跑** | **零依赖，npm 与 Skill 拷贝皆可独立跑** |

---

## 6. slim-pm 特有约束深度分析

### A. CLI 与 Server

- **当前分离实态**：`scripts/pm.mjs`（5 行）负责 shebang 与顶层异常兜底；`scripts/lib/cli.mjs`（343 行）负责 CLI 参数解析、命令分发与终端输出；`scripts/lib/server.mjs`（426 行）负责本地 HTTP 服务。业务逻辑已下沉至 `tasks-core.mjs`、`tasks-ops.mjs`、`docs.mjs`、`import.mjs`、`doctor.mjs`、`install.mjs`。
- **是否需要进一步分离**：
  - **CLI 入口与 Server 实现已经分离**，无需为了形式再造抽象层，但 `server.mjs` 存在**“可编程纯净度不足”**的问题：它在端口监听 `error` 事件内直接调用 `fail()`（执行 `process.exit(1)`，见 `server.mjs:410,412`），导致测试或未来嵌入场景无法以 Promise/Error 优雅捕获启动失败；同时 426 行内混合了静态资产读取、CSRF 安全校验、JSON API 路由表和 HTTP 服务生命周期。
  - **是否需要独立 API 层**：在当前 17 条 HTTP 路由规模下，CLI 与 HTTP 路由直接复用 `tasks-ops.mjs` / `docs.mjs` / `install.mjs` 是精简且无重复逻辑的；但如果后续加入 `P8.10`（`/api/agent-env`）、`P9.14`（waves）、`P8.4`（archive）等路由，将 `server.mjs` 拆为**纯 HTTP 传输/静态安全层**与**API 路由处理器**（或拆出 `server-assets.mjs` / `api-routes.mjs`）会比引入“重型 Controller/Service/Adapter 三层架构”更契合 400 行模块上限。
  - **CLI 分发扩展性**：`cli.mjs` 当前用巨型 `if` 链分发 13 个命令（第 121–339 行），随着 `P8.4`/`P8.10`/`P8.11`/`P8.15` 落地，改为命令注册表或按命令组拆分处理器可避免突破 600 行限制。

### B. Frontend

- **`public/` 是否适合当前项目？**
  **不适合直接按 `public/` 语义套用**。原因如下：
  1. `resources/ui.html` **不是静态直出文件**——`server.mjs:130-141` 在每次 `GET /` 请求时动态替换 `data-default-lang` 与一次性随机 `data-csrf` Token；将其放在 `public/` 下容易让开发者或静态托管误以为 `/` 目录文件全部直接原样暴露。
  2. `server.mjs:21-42` 的 `readUiAsset()` 明确只通过 `/assets/ui/*` 白名单前缀提供 `.css`、`.js`、`.svg`、`.png` 四个扩展名，并做 `realpathSync` 越狱拦截，刻意不直接把根路径 `/` 映射成静态目录。
- **`resources/` 定位与内部结构**：
  当前 `resources/` 兼具“模板仓库 + 品牌图 + Web 静态前端”三重语义，且 `ui.html` 与 `logo.svg` 在 `resources/` 顶层，而 CSS 与 JS 在 `resources/ui/`。若保留 `resources/` 或改名 `assets/`，更清晰的逻辑分组是把 `ui.html` 与 `ui/` 收拢（或前端统一归于 `ui/`/`web/`，模板统一归于 `templates/`）。
- **现有前端模块分层与 Native ESM 评估**：
  - 现有 5 层模型（L0 `base` → L1 `model` → L2 `shared` → L3 `views/shell/drawer/modals/commands` → L4 `app/actions`）非常扎实，全部 44 个 JS 文件都在 4–306 行之间（远低于 400 行软阈值），且拥有 `tools/check.mjs` 的零构建 AST 级防退化护栏。
  - **无需重构前端内部分层**。仅需注意：`test/ui*.test.mjs` 在 Node.js 侧直接 `import` 前端 `.js` 文件依赖根目录 `package.json` 的 `"type": "module"`；如果未来移动前端目录，只需同步更新 `ui.html` 的 `/assets/ui/...`、`server.mjs`、`tools/check.mjs` 和测试导入路径，前端内部各模块之间相对 `./` 与 `../` 导入完全不受外部位置影响。

### C. Templates 与 Resources

通过检查 `tasks-ops.mjs:8-49`、`server.mjs:130-245` 和规划任务 `P8.8`（`note.template.md`），当前所谓 `resources/` 实际分为性质截然不同的三类资产：

| 资产类型 | 现有文件 | 消费时机与方式 | 是否应暴露给浏览器 |
| --- | --- | --- | --- |
| **项目初始化模板** | `overview.template.md`, `decisions.template.md`, `tasks.template.json`（及规划中的 `note.template.md`） | `pm.mjs init` 时读取、做 `{{PROJECT}}`/`{{UPDATED_AT}}`/`{{DATE}}` 变量替换并写入用户项目 `docs/project/` | **绝不** |
| **品牌静态资产** | `logo.svg`（及 `P9.11` 规划的 favicon） | `server.mjs` 通过 `/assets/logo`（及未来 `/favicon.*`）提供，同时作为 `ui.html` 缺失图标的占位 | 是（只读白名单） |
| **Web UI 运行时程序** | `ui.html` + `ui/styles/*.css` + `ui/js/**/*.js` | `pm.mjs ui` 时由 `server.mjs` 注入 CSRF 后返回 HTML 并通过 `/assets/ui/*` 服务 ESM/CSS | 是（只读白名单） |

**结论**：将“用户项目模板”与“Web UI 运行时”在子目录层面分离（例如 `templates/` 与 `ui/`，或 `resources/templates/` 与 `resources/ui/`）具有明确的工程收益，既降低了 `server.mjs` 静态路由误暴露模板的心理与配置风险（`test/server.test.mjs:39` 已专门构造了 `resources/outside.js` 越狱测试用例），也使 `P8.8` 新增模板时边界更直观。

### D. npm 与 Skill 双重分发（本次调查重点）

`slim-pm` 实际存在 **4 条分发/执行通道**，且相互之间必须共享同一套核心实现：

| 通道 | 入口路径 | 携带 `package.json`? | 携带文件范围 | 典型运行宿主环境 |
| --- | --- | --- | --- | --- |
| **1. `npm install`（全局/本地）** | `bin.slim-pm` -> `scripts/pm.mjs` | **是** | `package.json`, `README*`, `LICENSE`, `SKILL.md`, `scripts/`, `resources/` | 任意项目（含 CJS/Python/Go/空目录） |
| **2. `npx` / `npx github:`** | `npm` 拉包后执行 `bin` | **是** | 同上（临时缓存目录） | 任意项目（注意沙盒环境 `npx` 缓存可能 `EPERM`） |
| **3. `slim-pm install`（自有安装器）** | `node .agents/skills/slim-pm/scripts/pm.mjs` | **否** | `SKILL.md`, `scripts/`（12）, `resources/`（58）；Cursor 仅生成 `.cursor/rules/slim-pm.mdc` | 用户工作区或 `~/.agents/`、`~/.claude/` |
| **4. `npx skills add`（第三方安装器）** | 扫描并复制 Skill 目录 | 视安装器与仓库结构而定 | 若无 `skills/<name>/` 隔离，易受根文件干扰 | 用户工作区或全局 Agent 目录 |

针对提示词要求的 7 项核心检查结论如下：

1. **npm 包实际需要包含哪些文件**：`package.json`、`LICENSE`、`README.md`、`README.zh-CN.md`、以及全部自包含运行时（当前为 `SKILL.md` + `scripts/` + `resources/`）。绝不能包含 `docs/`、`test/`、`tools/`、`AGENTS.md`、`.github/`、`CONTRIBUTING.md`（当前 `package.json` `"files"` 已正确排除）。
2. **Skill 安装后需要复制哪些文件**：`install.mjs:191-218` 当前复制 `SKILL.md` + `scripts/**` + `resources/**`（共 71 文件/目标）。注意：Cursor 目标当前只生成单文件 `.cursor/rules/slim-pm.mdc`，并将调用指令替换成 `npx slim-pm`（`install.mjs:60`），因此 **Cursor rule-only 模式强依赖用户已安装 npm/全局 `slim-pm` 或联网 `npx`**。
3. **如何处理 `package.json` 和 ESM 解析**：
   - **关键实证**：便携 Skill 副本目前**不复制 `package.json`**。因此所有 Node 端脚本必须坚持 `.mjs` 扩展名，且禁止使用依赖 `package.json` 的 `"imports"`（`#...`）或无扩展名导入；前端 `resources/ui/js/*.js` 在浏览器端依赖 HTTP MIME，仅在仓库开发期跑 `node --test` 时依赖根目录 `package.json` 的 `"type": "module"`。
   - **Cursor / `SKILL.md` 提示中的 `package.json` 污染风险**：不能假定用户项目拥有 `package.json` 或愿意安装 `slim-pm` 为业务项目依赖。
4. **如何处理资源路径与版本号漂移**：
   - `fs-paths.mjs:7-24` 当前用同一个 `PACKAGE_ROOT = path.resolve(__dirname, "../..")` 同时定位 `resources/` 和 `package.json`。
   - **隐患**：一旦运行时迁入 `skills/slim-pm/`，若只改一层目录，向上两级依然在 `skills/slim-pm/`，找不到根 `package.json`；若改写死向上四级去读根 `package.json`，则便携安装到 `.agents/skills/slim-pm/` 时会退回两级或四级越界读取业务项目的 `package.json`！
   - **必须解耦**：`RUNTIME_ROOT`（基于 `import.meta.url` 相对脚本自身定位 `SKILL.md` 与运行时资源）与 `PACKAGE_ROOT`（仅当存在同源 npm 包时读取元数据，**严禁无限向上查找**）。版本元数据建议采用单一来源（例如由 `tools/check.mjs` / CI 校验的内置版本常量或随运行时同目录发布的轻量版本清单文件，而非当前易漂移的 `FALLBACK_VERSION = "0.1.0"`）。
5. **如何避免依赖 GitHub 原始仓库路径**：全部路径解析均基于 `import.meta.url`，全部 CLI/UI/Doc 链接检查均通过 `resolvePaths` 定位用户工作区而非脚本仓库，测试中对 `REPO_ROOT` 的引用仅限于测试夹具。
6. **如何保证两种分发方式使用相同的核心实现**：保持“零构建单源”——无论 `package.json` 的 `bin` 还是 `install.mjs` / `npx skills add`，都直接指向或复制同一份未编译源码目录，不做两份同步拷贝。
7. **是否存在重复文件或不必要的资源复制？**
   - **无源码重复**（当前确实只有一份源码）。
   - **但存在一个高价值的战略分歧点（待所有者决策）**：当前 `install.mjs` 会把 **54 个 Web UI 文件**（占 Skill 副本总文件数 71 个中的 76%）全部复制到用户的 `.agents/skills/slim-pm/` 和 `.claude/skills/slim-pm/` 中，而且 `test/install.test.mjs:138-153` 与 `test/server.test.mjs:23-98` 明确要求便携 Skill 副本能直接启动完整的 `pm.mjs ui`。如果用户同时安装了 `agents` 和 `claude` 两个目标，每个用户项目里都会写入 `143` 个文件。这是“保证完全离线便携启动 Web UI”换取的合理代价，还是未来可以通过让 Skill 仅做轻量 CLI、UI 由 npm/全局包提供来瘦身，值得在第 11 节保留开放讨论。
   - **另外发现两处安装器升级隐患**：(a) `install.mjs:131-153` 逐文件覆盖，若 v2 重命名或删除了 `resources/ui/js/` 下的旧模块，`--force` 升级后旧文件会残留成为孤儿文件（已在 `P11.5` / `LCA-04` 记录）；(b) `install.mjs:133` 用 `path.resolve` 做自覆盖判断而非 `fs.realpathSync`，对 `npx skills add` 生成的符号链接场景不够健壮（已在 `P11.5` 记录）。

### E. 测试与开发基础设施

- **`test/` 与 `tools/` 边界**：
  - `test/helpers.mjs` 位于 `test/` 根部且文件名未被 `node --test` 过滤机制忽略（Node 内置测试运行器会执行所有 `test/*.mjs`），导致 67 项测试输出中多出一条 `✔ test\helpers.mjs`（见实测输出）。移入 `test/helpers/index.mjs` 或改名为非 `.test.mjs` 匹配模式（如 `test/_helpers.mjs` 配合显式 glob，或置于 `test/support/helpers.mjs`）即可消除。
  - **测试类型混合**：纯内存单测（`ui-modules.test.mjs`、`ui.test.mjs`、`check.test.mjs`）与子进程 CLI/HTTP 集成测试（`tasks.test.mjs`、`server.test.mjs`、`install.test.mjs`）平铺在同一目录，且缺少 `npm pack` 真实打包解包至隔离目录的端到端冒烟测试（已在 `P7.4` 补充验收条件）。
  - **工具门禁不对称**：`tools/check.mjs` 对前端执行了非常严谨的 AST/分层/无环/400-600 行门禁，但对后端 `scripts/lib/*.mjs` 仅调用 `node --check` 查语法，未校验 `docs/project/architecture.md` §3 约定的后端分层（L2→L1c→L1b→L1a→L0）与 400/600 行限制（`server.mjs` 已达 426 行）。
- **`docs/` 目录边界与文档张力**：
  - `docs/` 下同时存在：(1) 公开 Dogfooding 账本 `docs/project/`；(2) 本地 `.gitignore` 排除的原型 `docs/*.html`。
  - `docs/project/` 内部同时存在契约（`architecture.md`）、账本（`tasks.json`、`overview.md`、`decisions.md`、`roadmap.markmap.md`）、长篇审查报告（`slim-pm-lifecycle-architecture-review.md`，417 行）以及严格受 `doctor` 50 行上限约束的单任务笔记 `docs/project/notes/*.md`。
  - **实证冲突**：`scripts/lib/docs.mjs:103-104` 会扫描 `docs/project/notes/*.md` 下全部 Markdown 文件并强制检查 `<= 50` 行。因此，**将长篇研究报告放入 `docs/project/notes/architecture-structure-research.md` 必然触发 `doctor` 的 `doc-line-caps` 告警**（而 `slim-pm-lifecycle-architecture-review.md` 放在 `docs/project/` 根部则绕过了该检查）。这暴露出 `docs/project/` 缺少一个合理的“长篇研究/审查归档位”或分类机制（与 `P8.13` 关联）。
- **CI / 发布耦合点**：
  - `.github/workflows/ci.yml` 仅测试 `ubuntu-latest` 与 `windows-latest`（未含 `macos-latest`），直接运行 `npm run check`、`node --test` 与 `npm pack --dry-run`。
  - `.github/workflows/publish.yml:36-39` 同时设置了 `permissions.id-token: write`、`npm publish --provenance` 与 `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`，在 npm Trusted Publishing（OIDC）下存在已知冲突风险（已在 `P7.3` 记录）。

---

## 7. 当前结构合理之处、存在的问题及代码证据

### 7.1 已证明合理、不应为重构而重构的部分

1. **零构建 Native ESM + CSS 前端体系（`resources/ui/` + `tools/check.mjs`）**：44 个 JS 模块均不超过 306 行，5 层单向无环架构受自动门禁保护，且经 `test/ui*.test.mjs` 与 `test/server.test.mjs` 全面覆盖。
2. **后端纯标准库 `.mjs` 策略（`scripts/pm.mjs` + `scripts/lib/*.mjs`）**：无 `dependencies`、无构建产物，确保包复制到非 Node 或 CJS 项目时仍可直接执行。
3. **CLI 与 HTTP Server 共享领域层**：`tasks-core.mjs` / `tasks-ops.mjs` / `docs.mjs` / `install.mjs` 为 CLI 与 Web API 共同服务，无重复核心逻辑。
4. **`npm files` 白名单机制（`package.json:26-33`）**：严格隔离了 `docs/`、`test/`、`tools/`、`AGENTS.md` 与 `.github/`。
5. **路径安全与乐观并发设计**：`pathIsInside` + `realpathSync` 符号链接越狱防护（`docs.mjs`、`server.mjs`）、文件级 `updatedAt` 乐观锁（`tasks-core.mjs`、`api.js`）、CSRF 防护（`server.mjs`）。
6. **`DEC-013` / `DEC-019` 先稳功能后收口目录的排期策略**：在 `P8`/`P9` 多条工作线推进期冻结大规模目录迁移，避免了无谓的合并冲突。

### 7.2 当前结构存在的问题与代码证据总表

| 编号 | 问题摘要 | 代码 / 配置证据 | 严重度 | 关联既有任务 / 决策 / 审查项 |
| --- | --- | --- | --- | --- |
| **S-01** | `SKILL.md` 在仓库根目录，与开发/文档目录混处，不利于 `npx skills add` 边界隔离 | `SKILL.md`、`package.json:26-33`、`install.mjs:157` | 高 | `DEC-013`, `P7.4`, `LCA-01` |
| **S-02** | `PACKAGE_ROOT` 与运行时根耦合，便携拷贝缺 `package.json` 触发 `FALLBACK_VERSION = "0.1.0"` 漂移 | `scripts/lib/fs-paths.mjs:7-24` | 高 | `P8.6`, `LCA-02`, `LCA-03` |
| **S-03** | `resources/` 混放用户项目模板、品牌资源与 Web UI 运行时代码，`ui.html`/`logo.svg` 与 `ui/` 层级不对称 | `resources/*.template.*`, `resources/logo.svg`, `resources/ui.html`, `resources/ui/` | 中 | `LCA-14`, `P8.8` |
| **S-04** | `server.mjs` 达 426 行（超 400 行软阈值），混合安全/静态/API/端口生命周期且在错误回调中 `process.exit` | `scripts/lib/server.mjs:21-42,143-194,402-413` | 中 | `P8.5` 后续质量演进 |
| **S-05** | `tools/check.mjs` 仅检查前端分层/无环/行数，后端缺乏同等自动门禁 | `tools/check.mjs:122-141` | 中 | `P11.3` |
| **S-06** | `install.mjs` 逐文件覆盖缺受管文件清单，升级删除/重命名模块会留下孤儿文件；自覆盖检测未 `realpathSync` | `scripts/lib/install.mjs:131-153,201-218` | 中 | `P11.5`, `LCA-04` |
| **S-07** | `test/helpers.mjs` 被 `node --test` 误计为测试文件；缺少隔离 `npm pack` 真实安装冒烟测试 | `test/helpers.mjs`（实测输出 `✔ test\helpers.mjs`）；`test/install.test.mjs` 仅测仓库与目录拷贝 | 中 | `P7.4` 补充验收, `LCA-08` |
| **S-08** | 对外 `README.md` / `README.zh-CN.md` 的仓库结构图滞后（仍显示单文件 `pm.mjs` 与 3 个模板） | `README.md:92-104`, `README.zh-CN.md:92-104` | 中 | `P7.1`, `LCA-12` |
| **S-09** | `docs/project/` 缺乏长篇架构研究/审查文档的合规归档位置（放 `notes/` 触 `<=50` 行告警） | `scripts/lib/docs.mjs:103-104`, `docs/project/slim-pm-lifecycle-architecture-review.md` | 低 | `P8.13`, `P11.6`, `LCA-13` |
| **S-10** | Cursor rule-only 模式下 `SKILL.md -> .mdc` 写死 `npx slim-pm`，无离线回退且沙盒易 `EPERM` | `scripts/lib/install.mjs:60` | 中 | `P8.6`, `LCA-11` |

---

## 8. 候选架构方案（4 种实质不同的组织模式）

以下 4 种方案在**分发边界、入口形态、运行时载荷、以及 Skill 与 npm 关系**上存在本质差异，而非简单的目录重命名。

### 方案 A：根目录扁平加固型（进化现状，低迁移成本）

**核心思想**：保留现有根目录 `scripts/`、`resources/`、`SKILL.md` 的平铺结构，仅在内部做目录细分与路径/门禁加固，不引入 `skills/slim-pm/` 嵌套层。

```text
slim-pm/
├── scripts/
│   ├── pm.mjs                     # [bin] 5行入口
│   └── lib/                       # 后端 L0-L2（可按需拆出 server-assets.mjs / api-routes.mjs）
├── resources/
│   ├── brand/logo.svg             # 或保留 logo.svg
│   ├── templates/                 # init 专用模板（overview, decisions, tasks, note）
│   └── ui/                        # index.html(原 ui.html) + styles/ + js/
├── test/
│   ├── support/helpers.mjs        # 移出 test/*.mjs 自动匹配
│   └── *.test.mjs
├── tools/check.mjs                # 扩展后端分层/行数检查
├── docs/
├── SKILL.md
└── package.json                   # bin -> ./scripts/pm.mjs
```

- **路径与分发机制**：`RUNTIME_ROOT` 基于 `import.meta.url` 定位；`install.mjs` 复制 `SKILL.md` + `scripts/` + `resources/`；通过内置版本常量 + `check.mjs` 校验解决无 `package.json` 副本版本漂移。
- **适用条件**：认为 `npx skills add` 可以通过仓库根 `SKILL.md` 正常消费，且团队高度看重“零文件搬迁、零测试导入改写成本”。
- **局限**：无法从物理目录上把 `SKILL.md` 与 `test/`、`tools/`、`docs/`、`AGENTS.md` 隔离开；第三方 Skill 安装器对根 `SKILL.md` 仓库复制时的资产边界控制较弱。

---

### 方案 B：`skills/slim-pm/` 单一便携运行时收口型（与 `DEC-013` / `agentskills.io` 对齐）

**核心思想**：将“跨渠道分发的自包含运行时包”完整收口到一个符合 `agentskills.io` 规范的独立子目录 `skills/slim-pm/` 中；仓库根目录退化为“npm 包包装壳 + 开发/测试/文档基础设施”。

```text
slim-pm/
├── skills/
│   └── slim-pm/                   # [唯一真源便携运行时] npm 与 npx skills add 共享同一目录
│       ├── SKILL.md               # Skill 元数据与 SOP
│       ├── VERSION                # 或 scripts/lib/version.mjs（单一版本源，不再向上读根 package.json）
│       ├── scripts/
│       │   ├── pm.mjs             # [npm bin 指向此处]
│       │   └── lib/
│       └── assets/                # 或保留 resources/（子变体 B1: assets/, B2: resources/）
│           ├── templates/         # overview, decisions, tasks, note 模板
│           ├── brand/logo.svg     # 品牌静态资产
│           └── ui/                # ui.html + styles/ + js/
├── scripts/
│   └── pm.mjs                     # 2 行开发转发垫片（不入 npm 包，方便本地 `node scripts/pm.mjs`）
├── test/
│   ├── support/helpers.mjs
│   ├── unit/ & integration/       # 可选分层
├── tools/check.mjs
├── docs/
├── AGENTS.md / README*.md / LICENSE
└── package.json                   # bin -> ./skills/slim-pm/scripts/pm.mjs
                                   # files: ["README.md","README.zh-CN.md","LICENSE","skills/slim-pm/"]
```

- **路径与分发机制**：
  - `RUNTIME_ROOT = path.resolve(__dirname, "../..")` 直接精准落在 `skills/slim-pm/`（无论在源码仓、npm `node_modules/slim-pm/skills/slim-pm/` 还是用户 `.agents/skills/slim-pm/` 中，相对深度完全恒定）。
  - npm `"bin"` 直指 `./skills/slim-pm/scripts/pm.mjs`，`"files"` 只放行 `skills/slim-pm/` 与对外文档；`npx skills add zevsol/slim-pm` 原生发现 `skills/slim-pm/` 并将整包精准拷贝/软链至用户环境。
  - **关键护栏**：为了保留“开发期直接 `node test/ui*.test.mjs` 导入前端 `.js`”，根 `package.json` 保持 `"type": "module"`；而便携运行时内的后端脚本仍维持 `.mjs`，确保被复制到外部 CJS 项目时零风险。
- **内部命名子变体**：
  - **B1（对齐 `agentskills.io`）**：将 `resources/` 改名为 `assets/`（`assets/templates/`, `assets/ui/`）。优点是语义最贴近 Agent Skills 规范；缺点是 `install.mjs`、测试及 `server.mjs` 全路径字面量改动更大。
  - **B2（保留 `resources/`）**：继续使用 `skills/slim-pm/resources/{templates,ui}/`。优点是与现有代码习惯、文档和既有记忆摩擦最小，可分步调整内部子目录。
- **适用条件**：明确坚持“npm 与便携 Skill 必须 100% 离线同源且自包含”，且把 `npx skills add` 生态兼容作为一等公民。

---

### 方案 C：经典 Node.js 应用分层型（基于初步设想修正优化的 `bin/` + `src/` + `web/` + `templates/`）

**核心思想**：参照 `http-server` / `reveal-md` / `docsify-cli` / `OpenSpec` 等传统 Node.js CLI 工具，在仓库根按技术层划分职责。针对用户初步设想中 `bin/cli.js` 与 `public/` 的潜在陷阱，做了 ESM 与安全语义修正：

```text
slim-pm/
├── bin/
│   └── slim-pm.mjs                # 必须 .mjs + #!/usr/bin/env node（可执行薄 CLI 壳）
├── src/
│   ├── cli/                       # 命令分发与帮助
│   ├── server/                    # HTTP 服务、CSRF、API 路由、静态安全托管
│   ├── core/                      # tasks-core, tasks-ops, markmap, docs, import, doctor
│   ├── install/                   # installSkill（需处理散落路径映射）
│   └── shared/                    # util, fs-paths
├── web/                           # [非 public/] 因 ui.html 需注入 CSRF，不建议叫 public/
│   ├── index.html                 # 原 ui.html
│   ├── logo.svg
│   ├── styles/
│   └── js/
├── templates/                     # 独立项目初始化模板（overview, decisions, tasks, note）
├── test/
├── tools/
├── docs/
├── SKILL.md
└── package.json                   # bin -> ./bin/slim-pm.mjs; files: ["SKILL.md","README*","LICENSE","bin/","src/","web/","templates/"]
```

- **不可回避的核心架构张力（方案 C 的分岔点）**：
  一旦源码拆散到仓库根的 `bin/`、`src/`、`web/`、`templates/` 四个顶层目录，便携 Skill 安装就面临两难：
  - **子模式 C1（Skill 退化为薄规范，依赖 npm/npx 运行）**：`.agents/skills/slim-pm/` 仅放 `SKILL.md`（及可选参考文档），执行命令统一写 `npx slim-pm` 或全局 `slim-pm`。优点是仓库结构符合大多数前端/Node 工程师直觉、零文件复制冗余；缺点是**彻底放弃便携离线 Skill 能力**，在禁用网络或触发 `npx` `EPERM` 的沙盒环境中无法独立工作（与现行 `DEC-002`/`DEC-013` 相左）。
  - **子模式 C2（保留便携运行时，但需映射拼接或打包装配）**：`install.mjs` 复制时把 `bin/` + `src/` + `web/` + `templates/` 按新拓扑拼装进 `.agents/skills/slim-pm/`（或构建脚本生成 `skills/slim-pm/`）。缺点是源码内部相对导入路径在“源码仓态”和“Skill 装配态”下要么强绑定相同多目录结构（安装目标目录变得庞杂），要么被迫引入构建复制步骤，打破“零构建、零副本”红线。
- **适用条件**：仅当项目所有者决定**放弃“Skill 目录自包含便携脚本”路线**、转向类似 `OpenSpec` 的“npm-first CLI + 薄 Skill 文本指令”架构（子模式 C1）时，方案 C 才发挥出最大简洁度。

---

### 方案 D：核心与分发面解耦型（Core-First + 可选载荷分层）

**核心思想**：把“领域核心”（任务校验、树、Markmap、Doc Guard）从“交互壳层”（CLI、HTTP Server/Web UI、Agent Skill）中彻底解耦，并允许**按渠道裁剪载荷**（例如 Skill 副本只带轻量 CLI，不强制拷贝 54 个 Web UI 文件；或未来拆出独立库包 / `P10` 外置存储引擎）。

```text
slim-pm/
├── packages/                      # 或根目录下核心域与交付面分离
│   ├── core/                      # 纯领域引擎：tasks, tree, markmap, docs, doctor, waves（零 HTTP/UI 依赖）
│   ├── cli/                       # bin + CLI 命令 + install（可只依赖 core）
│   ├── ui-server/                 # HTTP Server + 原生 ESM Web UI（54 文件）+ logo
│   └── skill/                     # SKILL.md + 精简离线 CLI bundle（可选是否内嵌 ui-server）
├── templates/
├── test/
├── tools/
└── package.json
```

- **路径与分发机制**：npm 包发布完整能力（`core + cli + ui-server + templates + skill`）；便携 Skill 安装可根据 `--with-ui` 或策略仅复制 `SKILL.md + core + cli + templates`（~16 文件而非 71 文件），Web UI 交由 `npx slim-pm ui` 或 npm 安装提供（也可全量打包）。
- **适用条件**：适合团队未来计划对外发布编程 SDK（`import { buildTree } from "slim-pm/core"`）、或 `P10.1`/`P10.3` 落地后项目规模翻倍至 15,000+ 行、或有强烈诉求削减 `.agents/skills/slim-pm/` 写入文件数。
- **局限**：对当前 ~7,300 行（后端 2,635 + 前端 4,680 + CSS 793）的体量而言明显偏重；如果采用 npm Workspaces / 多包方案，会引入工作区链接、跨包版本管理、以及与零依赖便携单目录拷贝规则的摩擦。

---

## 9. 候选架构优缺点与长期维护成本对比

| 评估维度 | 方案 A（根扁平加固） | 方案 B（`skills/slim-pm/` 收口） | 方案 C1（经典分层 + 薄 Skill） | 方案 C2（经典分层 + 拼装 Skill） | 方案 D（核心与载体解耦） |
| --- | --- | --- | --- | --- | --- |
| **Node.js / npm 规范契合度** | 符合 | 符合 | 最符合大众 Node 习惯 | 符合 | 符合（多包偏重） |
| **`npx skills add` 边界洁净度** | 差（根 `SKILL.md` 与测试/文档混处） | **极佳**（天然匹配官方发现规则） | 一般（薄 Skill 可，但缺内置脚本） | 差（需额外生成或混合目录） | 好（`packages/skill/` 可发现，但需解决跨包引用） |
| **便携离线 Skill 独立运行** | 强（全量 71 文件） | **强（全量且自包含）** | **无**（依赖 npm/npx） | 强（但复制逻辑复杂） | 可选（CLI 独立，UI 按需） |
| **零依赖 / 零构建 / 零副本** | 完全保持 | **完全保持** | 完全保持 | 容易破戒（易滑向 build copy） | 易引入构建或内部链接复杂度 |
| **宿主 CJS 仓 ESM 安全性** | 高（`.mjs` 隔离） | **高（`.mjs` 隔离）** | 仅 npm 包内安全 | 高（若坚持 `.mjs`） | 中（跨目录解析需谨慎） |
| **模板 vs 运行时 vs UI 语义清晰度** | 较好（子目录区分后） | 好（`assets/` 或 `resources/` 内分层） | **最佳**（顶层物理隔离） | 最佳 | 最佳 |
| **后端扩充承载力（`P8.10`/`P8.11`/`P8.4`）** | 中（需拆 `server`/`cli`） | 好（同级模块扩展） | 极佳（`core/server/cli` 清晰） | 极佳 | 极佳 |
| **外部开发者第一眼理解成本** | 中（`scripts/` 易被误解为开发脚本） | 中（需理解 `skills/` 是核心） | **最低**（标准 Node 项目观感） | 中 | 较高（目录层级深） |
| **相对当前仓库的迁移冲击** | **极低** | 中等（全局路径搬移，但代码逻辑不变） | 高（改架构与测试） | 高（改架构 + 改安装器） | 极高 |
| **6–24 个月长期维护成本** | **中**（根目录持续变重，第三方 Skill 兼容隐忧） | **低–中**（一次收口后双渠道同源、路径恒定） | **低**（若接受放弃离线 Skill） | **高**（两套目录状态心智负担） | **高**（对当前项目体量维护冗余大） |
| **与现有 ADR / 任务兼容度** | 违背 `DEC-013` / `P7.4` 决议 | **完全对齐 `DEC-013` / `P7.4`** | 需推翻 `DEC-013` 与便携 Skill 测试 | 部分修改 `DEC-013` | 需重大新 ADR |

---

## 10. 迁移影响面与风险分析

无论最终选择方案 A 的局部调整、方案 B 还是方案 C/D，只要发生目录路径变更，都必须同步修改并验证以下精确影响面：

### 10.1 代码、测试与配置影响清单

| 类别 | 受影响文件与关键符号 | 具体受影响内容 |
| --- | --- | --- |
| **包配置** | `package.json` | `"bin.slim-pm"`、`"files"` 白名单、`"scripts.pm"` |
| **路径与安装核心** | `scripts/lib/fs-paths.mjs` (`PACKAGE_ROOT`, `RESOURCES_DIR`, `getPackageVersion`) | 需拆分 `RUNTIME_ROOT` 与可选 `PACKAGE_ROOT`；消除旧 `FALLBACK_VERSION` 漂移 |
| **模板加载** | `scripts/lib/tasks-ops.mjs` (`loadTemplate`) | 当前直接拼接 `path.join(RESOURCES_DIR, name)`，若移入 `templates/` 子目录必须同步 |
| **Web 服务** | `scripts/lib/server.mjs` (`loadUiHtml`, `readUiAsset`, `/assets/logo`) | 当前假设 `ui.html` 和 `logo.svg` 在 `RESOURCES_DIR` 根，静态资源在 `RESOURCES_DIR/ui` |
| **Skill 安装器** | `scripts/lib/install.mjs` (`scriptsDir`, `skillSrcPath`, `readManagedEntries`, `renderCursorRule`) | 源路径定位、目标复制目录结构、`node <skill-dir>/scripts/pm.mjs` 替换正则（第 60 行） |
| **静态检查门禁** | `tools/check.mjs` (`scriptsDir`, `libDir`, `frontend`) | 硬编码 `scripts/pm.mjs`、`scripts/lib/*.mjs` 与 `resources/ui/js/app.js` |
| **测试套件（~50+ 处）** | `test/helpers.mjs`, `test/install.test.mjs`, `test/server.test.mjs`, `test/ui.test.mjs`（15 条导入）, `test/ui-modules.test.mjs`（18 条导入） | `PM_SCRIPT` 路径、预期复制文件列表、33 条前端相对 `import` 路径、静态资源断言路径 |
| **文档与 CI** | `.github/workflows/{ci,publish}.yml`, `SKILL.md`, `AGENTS.md`, `README*.md`, `docs/project/{architecture,overview}.md` | CI 命令与触发路径、对外目录树说明、AI 协作指令中 `node scripts/pm.mjs` 调用路径 |

### 10.2 排期与多 Agent 并发风险

1. **当前进行中的工作线冲突（极高风险）**：
   - `docs/project/tasks.json` 显示 `P9.12`（全站 UI 换代）、`P8.6`（路径与 worktree 寻址修复）、`P8.8`（模板规约）、`P8.10`（Agent 环境扫描）、`P8.11`（拓扑波次）与 `P8.4`（冷热归档）均将在当前 `scripts/lib/` 与 `resources/ui/` 上高频修改；且本地已存在 `.worktrees/p8-17/` 并行分支。
   - 若在 `P8`/`P9` 收口前移动目录，所有未合入分支和后续任务都会遭遇路径冲突与大面积测试重写。这验证了 `DEC-013` / `P7.4` 将目录搬迁（若采用方案 B）放在 `deps: ["P8", "P9"]` 之后的合理性。
2. **建议任何目录重构前须满足的最小验收矩阵**：
   - `node tools/check.mjs`（前后端全量语法、分层、无环、行数检查）通过；
   - `node --test` 全量通过；
   - **隔离环境 `npm pack` 真包冒烟**：打包 `.tgz` → 在完全脱离本仓库的临时目录解包安装 → 执行 `init` / `next` / `doctor` / `ui` / `--version`，验证不依赖开发仓任何文件；
   - **跨模块类型宿主验收**：在含 `{"type": "commonjs"}` 的临时业务仓库及无 `package.json` 的空目录中运行便携 Skill 副本（Node 18/20/22），验证无 ESM/CJS 冲突与版本号误读。

---

## 11. 尚待项目所有者拍板的开放性架构问题

以下问题按本次课题要求**全部保持开放**，不预先下定论，供后续讨论决策：

1. **是否一定需要 `bin/`？**
   - *选项 1*：保持不设 `bin/`（当前 `"bin": "./scripts/pm.mjs"` 或方案 B `"bin": "./skills/slim-pm/scripts/pm.mjs"`），因为 npm 规范不要求 `bin/` 目录且便携 Skill 规范使用 `scripts/`。
   - *选项 2*：建立根 `bin/slim-pm.mjs`（方案 C），换取传统 Node CLI 工程最直观的入口辨识度，但需处理与便携 Skill 目录的结构差异。
2. **是否一定需要 `src/`？**
   - *选项 1*：延续 `scripts/lib/`（在无构建、直接执行 `.mjs` 的项目及 Agent Skill 规范中，`scripts/` 语义自然且无需编译产出对照目录 `dist/`）。
   - *选项 2*：改用 `src/`（方案 C/D），更符合通用 Node.js 应用认知，尤其适用于未来若引入 TypeScript 类型检查或独立 SDK 导出时。
3. **`public/` 是否一定比 `resources/`（或 `assets/`）更合理？**
   - 当前证据显示 **`public/` 并不比 `resources/`/`assets/` 更合理**：`ui.html` 需动态注入 CSRF Token 且模板文件不能暴露给浏览器。真正的选择在于 **`resources/`**（现状，改动小）vs **`assets/`**（对齐 `agentskills.io` 规范）vs **`web/`**（明确限定为本地 Web UI，模板另置）。
4. **`templates/` 是否必须独立？**
   - *选项 1（子目录独立）*：保留在 `resources/templates/` 或 `assets/templates/` 下，逻辑隔离但维持双目录分发简洁性。
   - *选项 2（顶层独立）*：提升为仓库根 `templates/`，仅在方案 C 或彻底放弃单一目录 Skill 复制时最顺畅。
5. **后端是否应该进一步拆分成 `core/`、`services/`、`adapters/`？**
   - 目前后端 12 个文件仅 2,635 行，已有清晰的 L0–L2 分层（`architecture.md` §3）。引入重型三层目录在当前体量下收益有限；更实际的问题是：**是否仅对超 400 行的 `server.mjs` 做轻量拆分（如分离静态安全、HTTP 路由与服务器启动工厂），以及把后端分层/行数检查纳入 `tools/check.mjs`（关联 `P11.3`）？**
6. **前端是否应该维持现有分层？**
   - 现有 L0–L4（44 JS + 9 CSS）已通过 `P8.7` 验证，与即将到来的 `P9.12`（三分区壳层）和 `P9.x` 高度契合。核心开放问题是：**保持现有内部分层不动，还是随整体目录方案改变其外层宿主路径（`resources/ui/` vs `skills/slim-pm/assets/ui/` vs `web/`）？**
7. **是否有必要引入 `package.json` 的 subpath `exports` / `imports`？**
   - **`"imports"`（`#...`）**：在便携 Skill 不带 `package.json` 的前提下会直接破坏运行时，属于风险项而非增益项。
   - **`"exports"`**：除非 `slim-pm` 计划作为库被其他 Node 包 `import`（例如测试外部集成或插件扩展 API），否则纯 CLI 工具引入 `"exports"` 反而会限制未声明路径的测试直接引用（注意 `test/ui*.test.mjs` 是相对路径导入，但若未来有外部脚本引入需权衡）。
8. **是否应该把 CLI、Server/Web UI 和 Skill 拆分成不同的发布单元或安装载荷？**
   - *选项 1（单包 + 全量自包含 Skill，现状/方案 B）*：体验最简单（一个命令即含 CLI+UI），代价是每个项目安装目录写入 71–143 个文件。
   - *选项 2（单 npm 包 + 轻量 CLI-only Skill，或独立 UI 子包）*：大幅瘦身 Skill 副本，但要求 `pm.mjs ui` 在本地有全局/npm 包支撑，在离线/严格沙盒环境下能力降级。
9. **是否应该采用其他成熟的项目组织模式？**
   - 本报告中除用户设想的经典 Node 分层（方案 C）外，补充了 **`agentskills.io` 便携收口模式（方案 B）** 与 **Core-First 载荷裁剪模式（方案 D）**，待对比权衡。
10. **补充治理问题：`DEC-013` / `P7.4` 的再确认与 `P8.6` / `P11.5` / `P11.6` 协调**
    - 是否维持 `DEC-013`（在 `P8`/`P9` 完成后落地 `skills/slim-pm/` 收口），还是借本次调查重新修订 `DEC-013`？
    - 便携 Skill 的版本单一源具体采用“内置常量/manifest + `check.mjs` 一致性校验”还是其他机制（`P8.6`）？是否引入受管清单防升级残留旧模块（`P11.5`）？
11. **补充文档问题：`docs/project/` 下长篇架构研究/审查文档的合规放置位（关联 `P8.13`）**
    - 当前 `docs/project/notes/*.md` 硬上限为 50 行，而架构审查（417 行）与调研报告（数百行）均远超 50 行。应明确此类文档长期置于 `docs/project/reports/`、`docs/research/` 还是保留 `docs/project/` 根部，以及 `doctor` 是否需要跳过或单设规范。

---

## 12. 参考资料及官方文档链接

### 12.1 官方规范与生态标准

- Node.js 官方文档 — Modules: Packages（`type`, `exports`, `imports`, 显式扩展名与双模解析）：<https://nodejs.org/api/packages.html>
- Node.js 官方文档 — ECMAScript Modules（`import.meta.url`, `import.meta.dirname` 版本要求）：<https://nodejs.org/api/esm.html>
- npm 官方文档 — `package.json` 规范（`bin`, `files`, 必含文件清单）：<https://docs.npmjs.com/cli/v10/configuring-npm/package-json>
- npm 官方文档 — `npm-pack`：<https://docs.npmjs.com/cli/v10/commands/npm-pack>
- Agent Skills 开放规范（`SKILL.md`, `scripts/`, `references/`, `assets/`）：<https://agentskills.io/specification>
- Vercel Labs Agent Skills CLI（`npx skills` 发现与锁定机制）：<https://github.com/vercel-labs/skills>
- Anthropic 官方 Skills 仓库结构参考：<https://github.com/anthropics/skills>

### 12.2 同类开源项目仓库参考

- `typicode/json-server`：<https://github.com/typicode/json-server>
- `http-party/http-server`：<https://github.com/http-party/http-server>
- `webpro/reveal-md`：<https://github.com/webpro/reveal-md>
- `docsifyjs/docsify-cli`：<https://github.com/docsifyjs/docsify-cli>
- `Fission-AI/OpenSpec`：<https://github.com/Fission-AI/OpenSpec>

### 12.3 本仓库核验证据文件

- 包与构建配置：[package.json](file:///d:/Workspace/Lab/slim-pm/package.json)、[ci.yml](file:///d:/Workspace/Lab/slim-pm/.github/workflows/ci.yml)、[publish.yml](file:///d:/Workspace/Lab/slim-pm/.github/workflows/publish.yml)、[check.mjs](file:///d:/Workspace/Lab/slim-pm/tools/check.mjs)
- Skill 与对外文档：[SKILL.md](file:///d:/Workspace/Lab/slim-pm/SKILL.md)、[README.md](file:///d:/Workspace/Lab/slim-pm/README.md)、[README.zh-CN.md](file:///d:/Workspace/Lab/slim-pm/README.zh-CN.md)、[AGENTS.md](file:///d:/Workspace/Lab/slim-pm/AGENTS.md)
- 后端核心与路径/安装/服务模块：[pm.mjs](file:///d:/Workspace/Lab/slim-pm/scripts/pm.mjs)、[fs-paths.mjs](file:///d:/Workspace/Lab/slim-pm/scripts/lib/fs-paths.mjs)、[install.mjs](file:///d:/Workspace/Lab/slim-pm/scripts/lib/install.mjs)、[server.mjs](file:///d:/Workspace/Lab/slim-pm/scripts/lib/server.mjs)、[cli.mjs](file:///d:/Workspace/Lab/slim-pm/scripts/lib/cli.mjs)、[docs.mjs](file:///d:/Workspace/Lab/slim-pm/scripts/lib/docs.mjs)、[tasks-ops.mjs](file:///d:/Workspace/Lab/slim-pm/scripts/lib/tasks-ops.mjs)
- 前端壳层与测试套件：[ui.html](file:///d:/Workspace/Lab/slim-pm/resources/ui.html)、[app.js](file:///d:/Workspace/Lab/slim-pm/resources/ui/js/app.js)、[helpers.mjs](file:///d:/Workspace/Lab/slim-pm/test/helpers.mjs)、[install.test.mjs](file:///d:/Workspace/Lab/slim-pm/test/install.test.mjs)、[server.test.mjs](file:///d:/Workspace/Lab/slim-pm/test/server.test.mjs)、[ui.test.mjs](file:///d:/Workspace/Lab/slim-pm/test/ui.test.mjs)、[ui-modules.test.mjs](file:///d:/Workspace/Lab/slim-pm/test/ui-modules.test.mjs)
- 项目架构契约与历史审查：[architecture.md](file:///d:/Workspace/Lab/slim-pm/docs/project/architecture.md)、[decisions.md](file:///d:/Workspace/Lab/slim-pm/docs/project/decisions.md)、[overview.md](file:///d:/Workspace/Lab/slim-pm/docs/project/overview.md)、[slim-pm-lifecycle-architecture-review.md](file:///d:/Workspace/Lab/slim-pm/docs/project/slim-pm-lifecycle-architecture-review.md)
