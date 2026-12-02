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
