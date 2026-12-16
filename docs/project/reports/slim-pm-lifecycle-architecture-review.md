# slim-pm 产品生命周期架构审查

> 类型：Architecture Review / Release Readiness Review
> 审查基线：`zevsol/slim-pm`，`main`，commit `cbd6efc5500c5992dc6760f6af8521f42dcce850`
> 状态：待开发 Agent 核验、分析与提案；**不是已批准的实施规范**。
> 目的：首版发布前明确源码、分发、安装、运行、能力与数据的生命周期边界。

## 0. 给开发 Agent 的指令

请先理解本报告，再结合当前工作区实际代码、`AGENTS.md`、`docs/project/architecture.md`、`docs/project/decisions.md`、`docs/project/overview.md` 和现有任务账本进行审查。

- 遵循仓库既有 Task-First、Git Hygiene、Boundary Guard 和人工审查门禁；本报告不覆盖既有规则。
- 本轮优先做只读核验与方案分析，不直接修改源代码、目录、任务状态、ADR、发布配置或 Git 历史。
- 审查基线可能落后于当前分支；逐项标记 `CONFIRMED` / `RESOLVED` / `PARTIAL` / `NOT_APPLICABLE` / `UNVERIFIED`，给出当前文件路径与证据。
- 对已有 P7.4、P7.5、P7.6、P8.6、P8.4、P10.1、P10.2 等任务做映射，避免重复立项或改变既定依赖顺序。
- 对涉及产品契约或已批准决策的变化，给出 A/B 方案、影响范围、迁移成本及推荐理由，等待用户确认。
- 不以本报告为理由引入新依赖、Monorepo、构建系统、数据库或服务端基础设施。
- 如需运行测试，先确认工作区和命令副作用；未执行的测试不得标记为通过。

## 1. 产品定位与非目标

slim-pm 是面向 AI Coding Agents 的零第三方运行时依赖、本地优先、低 Token 消耗的轻量项目管理与 Doc Guard 工具。

核心能力：统一任务账本、任务依赖与状态管理、文档边界守卫、派生可视化、人工审查，以及已规划的 Agent 环境透视、拓扑波次和冷热归档。

必须保持：

- Capability 跟人或 Agent 环境走；State 跟项目走；Control 由人掌握。
- Node.js 是工具运行环境，而不是业务项目必须采用的技术栈。
- 不绑定特定 Agent、业务语言、Git 托管平台或外部需求拆解工具。
- 单一任务状态源；派生视图不得变成第二个可独立编辑的状态源。
- 不强制使用 npm 项目依赖，不在 CLI 内调用 LLM，不承担复杂需求拆解。
- 保持现有零依赖、原生 ESM、无前端构建器等约束。
- npm 和 Agent Skill 分发应来自同一份受版本控制的运行时源码，但不同渠道安装的副本不天然同步。

## 2. 六种形态与四种管理职责

### 2.1 六种形态必须分别建模

| 形态 | 示例位置 | 内容 | 管理者 |
| --- | --- | --- | --- |
| D1 本地开发仓库 | `Workspace/slim-pm/` | 源码、测试、工具、自身研发账本、未提交或忽略的本地文件 | 开发者 / Git |
| D2 用户能力与运行目录 | `~/.agents/skills/slim-pm/` 或其他 Agent 支持的位置 | SKILL.md、可执行运行时或对其的引用 | Skill 安装器 / 用户 |
| D3 GitHub 公开仓库 | `github.com/zevsol/slim-pm` | 已公开提交的源码、文档、测试、社区与发行配置 | Git / GitHub |
| D4 npm Registry 发行态 | `slim-pm@<version>` / `.tgz` | 版本化发行包、元数据、dist-tags、完整性信息 | npm |
| D5 npm 用户安装态 | 全局安装目录、项目 `node_modules`、npx 缓存 | CLI 运行时与包元数据 | npm |
| D6 用户项目使用态 | 默认 `docs/project/`，可配置或远期外置 | 用户自己的任务、决策、项目概述、笔记与派生视图 | 用户 / slim-pm 数据操作 |

D1 与 D3 可以共用一个仓库，不应人为维护两套源码。D2 与 D5 可能同时存在，但不能默认认为是同一份物理文件或同一版本。D6 必须与安装和发行生命周期解耦。

### 2.2 四种职责

| 职责 | 负责 | 不负责 |
| --- | --- | --- |
| Source Management | Git 源码与协作 | 用户项目账本生命周期 |
| Package Management | npm 软件包发布、安装、更新、卸载 | 已复制的 Skill 自动同步 |
| Capability Management | Agent 能力发现、安装、更新与卸载 | 擅自迁移或删除用户数据 |
| Project State Management | 任务状态契约、读写、初始化、兼容、恢复 | 替 npm 管理包版本 |

## 3. 已发现的问题与待核验风险

下列优先级是审查建议，不是已批准的 `tasks.json` 优先级。P1 表示首版发布前应明确或验证，P2 表示可在边界明确后按风险安排；P0 仅用于核验中发现的实际阻断或数据安全缺陷。

### LCA-01 · 运行时发布边界未最终收口（P1，已有规划）

**证据：** 审查基线中 `SKILL.md`、`scripts/`、`resources/` 位于仓库根目录；`DEC-013` 和 `P7.4` 已规划迁移至 `skills/slim-pm/`。

**风险：** 源码开发入口、便携 Skill 边界和 npm 包根目录容易混淆；分发渠道可能逐渐形成各自的实现。

**核验与要求：**

- 认可或重新论证 DEC-013 的单一运行时源码方案，不默认推翻。
- 核验 `bin`、`files`、内部相对导入、资源解析、安装器复制、测试、CI、GitHub 直接安装和 Skill 安装器是否全部适配新目录。
- 保留根目录开发转发入口时，明确其不属于 npm 发行运行时。
- 不因目录迁移而增加源码副本或构建依赖。

### LCA-02 · 运行时根目录与 npm 包根目录耦合（P1）

**证据：** `scripts/lib/fs-paths.mjs` 使用 `path.resolve(__dirname, "../..")` 得到 `PACKAGE_ROOT`，从该目录读取 `resources/` 与 `package.json`。

**风险：** P7.4 迁移后，该相对路径可能指向 `skills/slim-pm/` 而非 npm 包根目录。独立 Skill 安装时也未必存在根 `package.json`。资源读取和版本读取需要不同的边界语义。

**核验与要求：** 明确 `runtimeRoot`、`packageRoot`（可选）、`workspaceRoot`、`stateRoot` 的职责及解析来源。运行时资产应相对自身位置定位；不依赖业务项目的 cwd 来查找自身资源。不通过无限向上查找误读业务项目的 `package.json`。

### LCA-03 · Skill 版本可能与 npm 版本失去一致性（P1）

**证据：** `fs-paths.mjs` 中 `FALLBACK_VERSION = "0.1.0"`；`getPackageVersion()` 在找不到 `package.json` 时使用回退值。`install.mjs` 的便携复制范围是 `SKILL.md`、`scripts/`、`resources/`。

**风险：** npm 发版后，独立复制的 Skill 仍可能报告旧版本，导致诊断、支持和升级判断错误。

**核验与要求：** 评估统一版本元数据（例如运行时 manifest 或可被便携安装携带的元数据），由单一版本来源维护；CI 校验一致性。无法确定版本时报告未知或开发态，不默认为旧发行版本。

**注意：** 具体采用 manifest、包元数据或其他方法由 Agent 提案；不要直接增加第二份人工维护的版本号。

### LCA-04 · 逐文件安装/覆盖可能生成混合版本（P1）

**证据：** `scripts/lib/install.mjs` 的 `writeManagedFile()` 对已存在文件默认跳过，`--force` 逐文件写入；`readManagedEntries()` 递归收集文件。

**风险：** 已安装旧版时，新文件可能被添加而旧文件被保留；强制升级也可能保留新版中已移除或重命名的旧模块。单个文件原子写入不等于整个安装事务原子提交。中途失败可能留下不完整运行时。

**核验与要求：**

- 模拟 vA → vB 更新（新增、修改、删除、重命名文件）。
- 模拟中途失败、重复安装、已有用户自定义内容、符号链接及目标路径冲突。
- 评估受管文件清单、所有权、完整性校验、暂存与替换、失败恢复；仅删除明确属于工具的文件。
- 安装过程不得覆盖或删除业务项目账本、用户自定义配置或第三方 Skill。
- `--dry-run` 不应写入目标文件系统；默认行为必须清晰且安全。

### LCA-05 · npm 与 Skill 的更新/卸载责任未完整定义（P1）

**证据：** 当前已知存在 `slim-pm install`（部署能力）与 npm 原生安装命令；尚未验证是否存在完整的 Skill 升级、卸载、冲突诊断机制。

**风险：** 用户误以为 `npm update -g slim-pm` 会更新复制到 Agent 目录的 Skill，或 `npm uninstall -g slim-pm` 会删除该 Skill。不同入口可能使用不同版本同时操作同一份账本。

**核验与要求：**

- 区分 npm 管理 CLI、slim-pm 管理自身部署的副本、第三方 Skills 安装器管理其安装产物三种所有权。
- 明确各渠道的安装、升级、卸载、重装、版本查询与故障恢复路径。
- 评估采用现有 `install` 安全重装、补充 `update` / `uninstall`，还是完全交给外部管理器；不要求新增所有命令。
- 禁止借 npm 安装或卸载的生命周期钩子隐式修改用户业务项目或所有 Agent 目录。
- 默认卸载仅清理受管能力，保留项目数据；不能接管不属于自身的安装产物。

### LCA-06 · 多安装渠道与实际执行版本存在歧义（P1）

**风险：** 用户可能同时拥有全局 CLI、项目级 npm CLI、npx 缓存和全局/项目 Skill。AI 使用绝对脚本路径与用户在终端输入 `slim-pm` 不一定运行同一个版本。

**核验与要求：** 对各种命令入口建立明确的解析说明和诊断能力。评估 `doctor` 是否适合报告当前执行版本、运行时位置、项目根、账本位置、可识别的其他副本及版本冲突。避免无界扫描 Home、缓存、磁盘或暴露秘密。

### LCA-07 · 项目根、工作目录与状态根混淆（P1，已有 P8.6）

**证据：** 基线 `resolvePaths()` 默认以 `process.cwd()` 为根，支持 `--root` 和 `--dir`。

**风险：** 用户在 `src/` 等子目录或错误的 Worktree 中运行 `init` / `next` / `ui` 时，可能命中错误项目或创建第二份任务账本；明确路径与自动发现之间缺少一致契约。

**核验与要求：**

- 对现有 `--root` / `--dir` 语义及优先级进行核验。
- 覆盖 Git 根、非 Git 项目、嵌套仓库、Worktree、符号链接和跨平台路径。
- 有歧义时显式报错或提示，不静默创建新账本；定义不存在账本时各命令的行为。
- 为 P10 外置账本保留集中解析的扩展点，但不要提前实现外置架构。

### LCA-08 · npm 发行产物与 Skill 便携产物需独立验收（P1）

**证据：** `package.json` 已采用 `files` 白名单；`P7.4` 会改变发行路径，`P7.3` 负责正式发版。

**风险：** 在源码仓库中运行正常，不代表从 tarball 或独立 Skill 目录运行正常。测试可能意外依赖仓库根目录、开发文件或未打包资源。

**核验与要求：**

- `npm pack --dry-run` 核验清单与不应进入包的内容。
- 实际 `npm pack`，从 tarball 在隔离目录安装并运行 CLI（不依赖源码目录）。
- 独立复制 Skill 至干净目录，仅携带声明的运行时资产，验证 CLI、init、doctor、UI 本地资源与版本。
- 核验 GitHub 直接安装和第三方 Skill 安装器的发现与复制行为；明确测试使用的 commit / tag / 工具版本。
- 禁止发布开发账本、测试、内部资料、秘密以及本地原型；公开 README / LICENSE 等发行元数据按实际规则验收。
- 以上测试优先纳入既有发布门禁，不创建重复的发布体系。

### LCA-09 · 项目数据所有权与兼容契约（P1）

**证据：** `docs/project/architecture.md` 已定义 schema v1 additive-only、状态单源与归档规划。

**风险：** 不同版本运行时操作同一账本时，旧版可能丢弃未知字段、重写不理解的状态或生成不一致的派生视图；初始化 `--force` 的行为也可能产生数据损失。

**核验与要求：**

- 区分用户源数据（tasks、decisions、overview、notes、未来 archive）与可再生成的 Markmap。
- 验证旧数据由新版读取、新数据由旧版读取/写入、未知字段保留以及不兼容版本拒绝写入的策略；不要将 additive-only 等同于自动双向兼容。
- 明确 init 重复执行、升级、卸载、删除 Skill、清理 npm 缓存后数据的预期状态。
- 定义破坏性操作确认、备份与恢复边界；备份策略不必引入数据库或云服务。
- 针对已规划的归档和 ID 不复用规则，确保历史引用不会被破坏。

### LCA-10 · 多 Agent / 多进程写入的安全边界（P1，已有相关规划）

**证据：** 已有文件级 `updatedAt` 乐观版本契约与原子写入函数，P10 计划研究跨 Worktree 共享账本。

**风险：** 单文件原子替换只防止部分写入；如果版本检查与提交之间没有互斥或等价机制，仍可能发生 check-then-write 竞争。`tasks.json` 与派生 Markmap 分别写入也不代表跨文件事务一致。

**核验与要求：**

- 检查实际版本校验是否覆盖所有 CLI / HTTP 修改入口、检查与提交是否存在竞争窗口。
- 模拟两个独立进程同时修改、异常退出、派生文件生成失败、归档跨文件写入等场景。
- 规定 tasks 源数据与派生视图不一致时的检测与修复策略（优先复用 `doctor` / `build`）。
- 先判定现有实现风险，不预设必须采用某种锁机制；保持零第三方依赖。
- 不宣称当前跨 Worktree 账本天然共享；外置模式仍是 P10 的探索内容。

### LCA-11 · Agent 适配形态与生效边界（P1，已有 P7.5 / P8.10 / P9.13）

**证据：** `install.mjs` 对 `.agents` / `.claude` 安装便携运行时，对 Cursor 生成 `.mdc` 规则；当前全局 Cursor 安装路径有显式限制。

**风险：** 不同 Agent 的能力发现路径、全局/项目优先级、规则与 Skill 语义、脚本调用方式不同，不能以一个目录模板推断全部兼容。Cursor 仅安装规则时，运行时的发现与调用需单独验证。

**核验与要求：**

- 按官方支持的路径及行为核验目标 Agent，注明平台与版本；无法验证的兼容性不要宣称已支持。
- 对 Cursor rule-only 模式验证命令实际解析路径，不假设其拥有与 `.agents/skills/` 相同的运行时。
- 明确 Agent 环境透视只读、脱敏、受限路径、不持久化扫描结果的现有契约。
- 优先维护通用 Skill 与 CLI，不为所有 Agent 实现专用运行时。

### LCA-12 · 对外文档与实际架构存在漂移（P1，已有 P7.1 / P10.2）

**证据：** `README.zh-CN.md` 仍描述单文件 CLI 和旧仓库结构；实际已有 `scripts/lib/` 与原生 ESM UI 模块。`SKILL.md`、README、architecture、overview、CHANGELOG（规划）分别面向不同读者。

**核验与要求：**

- 对照实际 CLI 帮助、参数、状态、安装路径、包内容、支持渠道、版本及已实现功能。
- 明确 README 是外部人类入口，SKILL 是使用工具的 AI SOP，AGENTS 是开发本仓库的规则，不混用。
- 尚未发布 npm 包时，保证首跑命令真实可用，避免把计划中的 npm 发行状态当作事实。
- 建议在 P7.1 / P7.5 落地当前必要同步，长期自动防漂移仍由 P10.2 评估。

### LCA-13 · 公开仓库与开发私有资料边界（P2）

**证据：** 当前 `docs/project/` 是公开 Dogfooding 账本，`AGENTS.md` 明确本地 `docs/*.html` 原型不得随意删除。

**核验与要求：**

- 明确哪些路线图、ADR 和执行笔记可以公开；哪些原型、凭据、个人信息及商业策略必须本地或私有保存。
- 区分 Git 跟踪规则与 npm 打包白名单，两者不可互相替代。
- 不擅自迁移、删除既有本地原型或修改公开策略。
- 可将自身研发账本作为产品示例，但不要让外部用户误认为它是初始化模板或自己的项目数据。

### LCA-14 · resources 职责边界与内部模块布局（P2）

**证据：** `resources/` 当前同时包含初始化模板、Logo、HTML、CSS 和 JS 运行时代码。

**建议：** 保持现有后端与前端单向依赖分层，评估是否仅对模板、品牌资产与 UI 资源进行轻量分类。没有实际收益时不搬迁，不引入新的抽象层。任何路径变化需覆盖模板加载、静态资源 allowlist、打包、便携复制及测试。

### LCA-15 · npm 发布与版本治理（P1，已有 P7.3）

**证据：** `.github/workflows/publish.yml` 基线含 `id-token: write` 与 `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`；现有 P7.3 已要求核验并处理 Trusted Publishing 配置。

**核验与要求：**

- 核验实际 registry 包名所有权、是否已发布、当前 tag、Trusted Publisher 配置及 npm CLI / Node 版本要求。未验证的外部状态记为 `UNVERIFIED`。
- 按目标发布方式验证认证与 provenance，不输出凭据、不触发真实 publish。
- 明确 tag、package version、便携 Skill version 与发布产物的对应关系。
- 定义失败发布及撤回/修复策略；同一已发布版本不得以覆盖旧内容作为正常修复方式。

### LCA-16 · 外置状态控制面（远期，已有 P10.1）

**证据：** P10.1 已规划仓内/外置双模式、`SLIM_PM_HOME`、按 Git Remote 绑定项目、独立私有 Git 仓同步及双根安全边界。

**待研究：** 项目稳定身份（remote 变更、fork、多 remote、非 Git 项目）、跨 Worktree 并发、相对文档引用、沙盒权限、数据迁移和备份恢复。

**要求：** 不阻塞首版；不提前锁定外置目录与项目 ID 算法；当前仅确认路径解析和数据操作未形成不必要的硬编码耦合。

## 4. 参考目录方案（非强制）

### 4.1 开发仓库 / GitHub 公开源码

遵循 DEC-013 已规划的单一运行时目录。`templates/` 细分仅为可选建议。

```text
slim-pm/
├── .github/
├── docs/
│   └── project/                # 本工具研发账本，不进入 npm 运行时
├── skills/
│   └── slim-pm/                 # 可独立分发的运行时源码
│       ├── SKILL.md
│       ├── scripts/
│       │   ├── pm.mjs
│       │   └── lib/
│       └── resources/
│           ├── templates/       # 可选调整，非本轮强制项
│           ├── logo.svg
│           ├── ui.html
│           └── ui/
├── scripts/
│   └── pm.mjs                   # 开发转发入口，按 DEC-013 不入包
├── test/
├── tools/
├── AGENTS.md
├── CLAUDE.md
├── CONTRIBUTING.md
├── README.md
├── README.zh-CN.md
├── CHANGELOG.md                 # 计划中的发版资料
├── LICENSE
└── package.json
```

本地额外目录、未跟踪文件和设计原型依既有规则保留，不能将示意树视为删除清单。

### 4.2 npm Registry 发行包

```text
slim-pm-<version>.tgz
└── package/
    ├── package.json
    ├── README.md
    ├── README.zh-CN.md
    ├── LICENSE
    └── skills/slim-pm/
        ├── SKILL.md
        ├── scripts/
        └── resources/
```

预期由根 `package.json` 的 `bin` 指向 `./skills/slim-pm/scripts/pm.mjs`，`files` 白名单纳入运行时及必要公开发行资料。实际清单以 `npm pack` 为准。

### 4.3 用户安装态

```text
# npm 安装（实际 prefix / cache 路径由 npm 与平台决定）
<npm-prefix-or-project>/node_modules/slim-pm/
    package.json
    skills/slim-pm/...

# 独立 Skill 安装（以 agents 目录为例）
<user-home-or-project>/.agents/skills/slim-pm/
    SKILL.md
    scripts/...
    resources/...
```

两种安装态可以共存；目录是否复制或引用、升级策略和元数据格式待确认。不得要求用户业务项目拥有 `package.json`。

### 4.4 用户项目状态态

```text
user-project/
├── <业务项目自身文件>
└── docs/project/               # 当前默认路径，可通过已支持参数配置
    ├── overview.md
    ├── decisions.md
    ├── tasks.json              # 状态源
    ├── roadmap.markmap.md       # 派生视图
    ├── notes/                   # 按需
    └── archive.json             # P8.4 规划，非当前必有
```

初始化后的实际文件集合以当前 `init` 代码和模板为准；用户自有架构文档不应被工具随意接管。

## 5. 使用场景与发行验收矩阵

下表中的 npm 名称安装测试可先通过本地 tarball 等价验证。未确认 npm 正式上线前，不要求安装器从 registry 下载不存在的包。

| ID | 场景 | 必须验证的结果 |
| --- | --- | --- |
| V01 | 源码仓库开发入口 | 检查、测试、运行时路径正确 |
| V02 | npm tarball 干净安装 | CLI、模板、doctor、UI、版本正确；不依赖仓库源码 |
| V03 | npm 全局安装 | 多个工作区可运行；不强制修改业务 package.json |
| V04 | 项目级 npm 安装 | 版本可锁定；入口可通过项目本地 bin 调用 |
| V05 | npx 临时运行 | 正确初始化用户项目；清理临时包不删除项目数据 |
| V06 | GitHub 指定 ref 安装 | 可复现来源；资产完整 |
| V07 | 第三方 Skills 安装 | 正确发现 Skill 并获取声明的运行时资产 |
| V08 | slim-pm 自有安装器 | 全局/项目、目标选择、重复安装、dry-run |
| V09 | Cursor rule-only | 规则生效且有明确可用的 CLI 调用路径 |
| V10 | 旧版 → 新版 | 无混合版本；已移除文件正确处理；用户数据保留 |
| V11 | 卸载 / 重装 | 只处理对应受管资产；可恢复使用原账本 |
| V12 | 多入口版本不一致 | 能诊断真实执行版本；数据兼容策略可验证 |
| V13 | 非 Node 业务项目 | Java/Python/非 Git 项目可使用，无强制 npm 项目依赖 |
| V14 | 子目录、嵌套项目、Worktree | 路径解析可预测；不会误创建/写入错误账本 |
| V15 | 多 Agent 并发与异常退出 | 不静默覆盖有效数据；派生视图可修复 |
| V16 | Schema 兼容与 init | 旧数据可读；不兼容写入安全拒绝；重复 init 行为明确 |
| V17 | Windows / Linux / macOS | 路径、CLI 入口、权限、复制、UI 等关键流程跨平台 |
| V18 | Session 重置或更换 Agent | 不依赖历史会话即可按 Skill/项目文档恢复任务 |
| V19 | 发布清单与凭据边界 | 内部资料不入包；不泄露秘密；版本/发布来源一致 |

测试应优先复用 `node:test`、`npm run check`、现有 CI 和隔离临时目录。各平台未实测时明确标记，不声称全部通过。

## 6. 已有任务映射与建议排期

| 审查项 | 优先关联既有任务 | 建议 |
| --- | --- | --- |
| LCA-01/02/03/08/14 | P7.4、P8.6、P8.5 | 目录、路径、版本及发行验收共同评估 |
| LCA-04/05/06/11 | P7.5、P8.6、P8.10、P9.13 | 核验安装生命周期是否已有充分任务覆盖 |
| LCA-07 | P8.6 | 根目录识别与诊断 |
| LCA-09/10 | P8.1、P8.4、P9.7、P9.8 | 核验兼容性、并发及归档现有契约 |
| LCA-12/13 | P7.1、P7.2、P7.5、P7.6、P10.2 | 文档、公开边界和防漂移 |
| LCA-15 | P7.3 | 核验发行与版本治理 |
| LCA-16 | P10.1 | 保持远期探索，不提前实施 |

上述映射是候选关联，不表示任务之间应立即新增依赖。建议先完成轻量生命周期审查，再根据真实风险决定是否补充 P7.4 的验收条件或单独新增任务。尊重 DEC-013 / DEC-019 既有排期，避免在 P8/P9 并行开发中提前搬迁目录。

首版发布前最低要求：发行包完整、便携 Skill 可独立运行、版本可诊断、安装升级行为明确、用户项目数据不受安装卸载破坏、实际支持渠道有可复现验证。其他增强不应无条件阻塞 v1。

## 7. 请开发 Agent 返回的结果

### 7.1 逐项核验表

| ID | 当前状态 | 当前代码/契约证据 | 风险等级 | 已有任务 | 处理建议 |
| --- | --- | --- | --- | --- | --- | --- |
| LCA-01 | ... | 文件路径:行号 / DEC | ... | ... | ... |

对 LCA-01 至 LCA-16 全部给出结果。证据不足时标记 `UNVERIFIED`，不要把风险推测写成已确认缺陷。

### 7.2 架构提案

1. 当前真实的六种目录形态与文件生命周期。
2. 建议的目标运行时目录、各层根路径解析和发行边界。
3. npm / 自有 Skill installer / 第三方 Skills 的职责及版本一致性方案。
4. 安装、更新、卸载、项目初始化、数据兼容和恢复的最小契约。
5. 哪些决策已在现有 ADR 中明确，哪些需要用户重新选择；对于新增决策给出 A/B。
6. 可落地的最小验收矩阵，以及现有测试与缺失测试的映射。

### 7.3 任务治理建议

- 现有任务足以覆盖的部分：建议补充哪些验收条件。
- 真实缺口：建议新增哪些任务、最小范围、优先级与依赖理由。
- 可以推迟至 v1 之后的内容：明确不进入首版范围的理由。
- 可能与既有 ADR 或排期冲突的内容：列出并等待用户裁决。

最终先输出审查结果和提案，不自动立项、不提交代码、不发布 npm 包。由用户确认后再按现有治理流程执行。

## 8. 审查依据与局限

本报告来自对上述 GitHub commit 的只读审查，已读取完整目录树及关键文件，但没有运行本地测试、实际打包或安装，没有验证 npm Registry 的实时状态、第三方 Skills 生态兼容性或当前未提交的工作区。报告中的目录、优先级、命令扩展与生命周期要求均为审查建议；已有批准的契约以仓库最新有效记录为准。

- [固定基线目录树](https://github.com/zevsol/slim-pm/tree/cbd6efc5500c5992dc6760f6af8521f42dcce850)
- [architecture.md](https://github.com/zevsol/slim-pm/blob/cbd6efc5500c5992dc6760f6af8521f42dcce850/docs/project/architecture.md)
- [decisions.md](https://github.com/zevsol/slim-pm/blob/cbd6efc5500c5992dc6760f6af8521f42dcce850/docs/project/decisions.md)
- [overview.md](https://github.com/zevsol/slim-pm/blob/cbd6efc5500c5992dc6760f6af8521f42dcce850/docs/project/overview.md)
- [tasks.json](https://github.com/zevsol/slim-pm/blob/cbd6efc5500c5992dc6760f6af8521f42dcce850/docs/project/tasks.json)
- [install.mjs](https://github.com/zevsol/slim-pm/blob/cbd6efc5500c5992dc6760f6af8521f42dcce850/scripts/lib/install.mjs)
- [fs-paths.mjs](https://github.com/zevsol/slim-pm/blob/cbd6efc5500c5992dc6760f6af8521f42dcce850/scripts/lib/fs-paths.mjs)
- [package.json](https://github.com/zevsol/slim-pm/blob/cbd6efc5500c5992dc6760f6af8521f42dcce850/package.json)
- [publish.yml](https://github.com/zevsol/slim-pm/blob/cbd6efc5500c5992dc6760f6af8521f42dcce850/.github/workflows/publish.yml)
