# slim-pm

[English](./README.md) | 简体中文

**面向 AI 编程助手的零依赖、本地优先轻量项目管理与文档防膨胀守卫。**

单文件 Node.js CLI（仅使用内置标准库）+ 一份精简的 `SKILL.md`，无需 MCP Server、SQLite/Go 二进制、外部 SaaS 账号或动辄上千行的 Markdown PRD，即可让 AI 聚焦当下任务、让人一眼看清全局进度。

## 2 步快速上手

环境要求：仅需 **Node.js 18+** 运行时（零第三方 `dependencies`）。适用于**任意技术栈项目**（Python、Go、Rust、Java 等），无需 `npm install`，也无需项目包含 `package.json`。

### 第 1 步 — 安装

```bash
npm i -g slim-pm && slim-pm install
```

| 安装形态 | 适用场景 | 安装与接入 | CLI 调用方式 |
|---|---|---|---|
| **全局 CLI（推荐）** | 任意语言仓库（Python、Go、Rust、Java 等）与离线 / 受限沙盒中的 AI 助手 | `npm i -g slim-pm && slim-pm install` | `slim-pm <cmd>` |
| **项目本地依赖** | Node.js 单项目（免全局安装，按仓库锁定版本） | `npm i -D slim-pm && ./node_modules/.bin/slim-pm install` | `./node_modules/.bin/slim-pm <cmd>` |
| **免安装直跑（`npx`）** | 临时体验或一次性初始化 | `npx slim-pm install`（或 `npx github:zevsol/slim-pm install`） | `npx slim-pm <cmd>` |

- `slim-pm install` 仅写入轻量 `SKILL.md`（`.agents/` 或 `.claude/`）或 `.cursor/rules/slim-pm.mdc`，会自动识别工作区中的 Agent 目录（若均不存在则默认安装至 `.agents/skills/slim-pm/`）。
- 写入的规则会指引 AI 按优先级调用命令：`./node_modules/.bin/slim-pm` > `slim-pm` > `npx slim-pm`；若未安装 CLI，会提示你先运行 `npm i -g slim-pm`（严禁 AI 手改 `tasks.json`）。
- 同样支持社区 Skill 安装器（`npx skills add zevsol/slim-pm`），或直接运行 `slim-pm init`。

### 第 2 步 — 告诉你的 AI

对你的 AI 编程助手说一句话：

> `“用 slim-pm 初始化这个项目”`（或 `"Use slim-pm to initialize this project"`）

人类用户无需记忆复杂命令——随时打开 `docs/project/roadmap.markmap.md` 查看自动折叠的进度脑图，或启动内置本地网页控制台鼠标点选操作：

```bash
slim-pm ui
```

## 为什么选择 `slim-pm`？

| 工具 | 零依赖 | 上下文 Token 开销 | 人类可视化（脑图 + Web UI） | 文档防膨胀守卫 |
|---|---|---|---|---|
| **Beads (`bd`)** | 需 Go 二进制 / SQLite / Dolt | 极低 | 仅 CLI | 无 |
| **Task Master** | 需 npm + MCP + LLM Key | 中等 | 仅 CLI / MCP | 无 |
| **OpenSpec / Spec Kit** | CLI / 多模板目录 | 低–中 | 仅 Markdown 文件 | 部分支持 / 无硬行数红线 |
| **`slim-pm`** | **是（仅 Node 内置标准库）** | **极低**（`next --json`） | **自动 Markmap + 本地 Web UI** | **是（80/150/50 行红线 + A/B 停手门禁）** |

## 核心理念与特性

- **单一状态源（`tasks.json`）**：扁平数组树结构，仅叶子节点保存 `status`、`priority`（`P0`/`P1`/`P2`）与 `dependsOn`；父节点进度自动聚合，且自动拦截循环依赖。
- **极省 Token 的 `next --json`**：每次只返回未阻塞的 `doing`/`todo` 叶子任务（按 `doing -> P0 > P1 > P2` 排序），避免 AI 反复吞下整份待办清单。
- **人机双视图零漂移**：每次任务变更都会原子级重编译 `roadmap.markmap.md`（已完成分支自动加上 `<!-- markmap: fold -->`），并与内置 `ui` 网页控制台实时同源。
- **文档守卫与不可变决策日志（`decisions.md`）**：决策与状态解耦、`overview.md <= 80` 行、`notes/*.md <= 50` 行；遇到范围超纲或契约冲突时强制停手给出 A/B 选项。

<details>
<summary>CLI 命令参考（供 AI 助手与进阶用户查阅）</summary>

> 可按需使用 `./node_modules/.bin/slim-pm`、全局 `slim-pm` 或 `npx slim-pm` 调用。

```bash
# 安装轻量 Skill / 规则到 AI 助手目录
slim-pm install [--target auto|agents|claude|cursor|all] [--global] [--force] [--dry-run]

# 在当前工作区初始化 docs/project/
slim-pm init [--project "My App"] [--force]

# 获取未阻塞的下一批任务（AI 专用紧凑 JSON）
slim-pm next --json

# 打印完整任务树（支持按状态 / 优先级 / 标签 / 关键词组合过滤）
slim-pm list [todo|doing|review|done|blocked|dropped] [--priority P0|P1|P2] [--tag ui] [--search auth]

# 添加子任务（自动顺延编号：P1 -> P1.1, P1.2...）
slim-pm add P1 "实现认证流程" --priority P0 --depends P1.1 --tags auth,api --doc "docs/auth.md" --note "JWT + 冒烟测试"

# 编辑任意任务（标题、标签、关联文档、优先级、备注、折叠）
slim-pm edit P1.1 --tags auth,core --doc "DEC-002" --note "更新范围说明"

# 删除任务（含子任务或被依赖时需加 --force）
slim-pm remove P1.3 [--force]

# 更新叶子任务状态 / 优先级 / 依赖并重编译脑图
slim-pm set P1.1 review --note "本地验证通过"

# 将粗粒度叶子任务拆分为多个编号子任务
slim-pm split P1.2 "编写接口测试" "验证构建"

# 校验 tasks.json 并重新生成 roadmap.markmap.md
slim-pm build

# 运行只读项目健康与文档守卫体检
slim-pm doctor [--json] [--strict]

# 启动零依赖本地单页控制台（默认 http://127.0.0.1:4173）
slim-pm ui [--port 4173]
```

全局参数：`--root <workspacePath>`、`--dir <subpath>`（默认 `docs/project`）、`-h`/`--help`、`-v`/`--version`。

</details>

## 仓库结构

```text
slim-pm/
├── package.json              # 零依赖 npm 包与 "slim-pm" 命令入口
├── SKILL.md                  # AI 助手 SOP 与 Doc Guard 规范
├── scripts/
│   └── pm.mjs                # 自包含 Node 标准库 CLI 与本地 Web UI
└── resources/
    ├── overview.template.md
    ├── decisions.template.md
    └── tasks.template.json
```

## 开源协议

MIT
