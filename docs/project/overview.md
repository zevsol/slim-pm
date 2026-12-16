# Project Overview — slim-pm (Source of Truth)

> Keep <= 80 lines. Aligns goals, stack, acceptance gates, and non-goals.

## 1. Positioning & Tech Stack

- **Goal**: Zero-dependency, local-first project management + Doc Guard for AI Coding Agents.
- **Distribution**: Dual-mode repo — standard Agent Skill (`SKILL.md` + `scripts/pm.mjs` + `resources/`) and zero-dep npm CLI (`npx slim-pm` or `npx github:zevsol/slim-pm`).
- **Tech Stack**: Node.js >= 18 ESM, built-in stdlib only (`node:fs`, `node:http`, `node:path`, `node:url`, `node:os`, `node:test`).
- **当前主线**：P15 全局重审、设计与实现。先读 [产品定义研究稿](product-definition.md)，按需查看 [核验与待议问题](notes/p15-2.md)、[历史交接](notes/p15-1.md) 与 [原始路线](../history/pre-p15/roadmap.markmap.md)。
- P1–P14 停止调度。下表保留原验收口径，P8/P9 的汇总完成标记不代表整阶段验收。上方定位描述现有产品，未来定义待验证。

## 2. Stage Acceptance Gates (Real Verification Required)

| Stage | Definition of Done (Observed Output Required) |
|---|---|
| `P1` Setup & Scope | `docs/project/` initialized via `pm.mjs`; `node --check scripts/pm.mjs` and `next --json` pass |
| `P2` CLI & Install | `package.json` (`dependencies: {}`) passes `npm pack --dry-run`; `slim-pm install` verified on `agents`/`claude`/`cursor`/`all` |
| `P3` Docs & Tests | Concise `README.md` + `README.zh-CN.md` + `SKILL.md` synced; `node --test` passes all CLI/cycle/install/UI API tests |
| `P4` Release & CI | GitHub Actions CI & npm publish workflow added; metadata locked; `BOOTSTRAP.md` cleaned; GitHub repo pushed |
| `P5` Model & UI v2 | Backward-compatible `tags`/`doc`, `edit`/`remove`/`list` filters & refactored Web UI verified by tests + live browser |
| `P6` UI 升级与命令中心 | 修复审计 P0/P1 缺陷；新增阶段/子任务全面选择器化；吸收 Stitch 视图精华并上线图形化命令中心；全量测试与浏览器实测通过 |
| `P7` 公开文档与推广发布 | 清理原型与施工残留；第一人称双语 README + 截图 + SEO/Changelog 就绪；通过 OIDC Trusted Publishing 发布首版 |

## 3. Hard Boundaries & Deferred Scope

- **Non-Negotiable Constraints**:
  1. **Zero dependencies**: `package.json` `dependencies` stays `{}`. Keep `scripts/pm.mjs` as the CLI entry and ship its Node.js standard-library-only runtime modules with npm and Skill installs.
  2. **Token minimalism**: Flat `tasks.json`, compact `next --json`, hard doc caps (`overview.md <= 80`, contracts `<= 150`, `notes/*.md <= 50`).
  3. **Single source of truth**: Only leaf nodes in `tasks.json` hold status/priority/deps; `decisions.md` is append-only with no status; `roadmap.markmap.md` is auto-generated only.
  4. **Human-friendly, zero cognitive load**: 2-step quickstart in README; complex CLI flags stay in `SKILL.md` / collapsed reference.
  5. **Real verification & review gate**: Always run real checks and observe output before marking a task `review`; only mark `done` after human review or explicit user authorization.
- **Explicitly Deferred (`P9` / Later)**:
  - External databases (SQLite/Dolt), Go/Rust binaries, build bundlers.
  - MCP Server, LLM API calls inside CLI, multi-agent roleplay workflows.
  - Heavy multi-file proposal/spec ceremonies per change.
  - Cloud sync, SaaS accounts, or heavy UI i18n (`--lang zh` only if kept minimal).

## 4. `notes/<id>.md` On-Demand Rule

- Create `docs/project/notes/<id>.md` (<= 50 lines) only when an active `doing` task needs scratch context beyond a one-line `tasks.json` note.

## 5. Entry Points

- [decisions.md](decisions.md): Append-only ADR log.
- [architecture.md](architecture.md): Binding cross-task contract (schema, lifecycle, modules, waves; <= 150 lines).
- [tasks.json](tasks.json) / [roadmap.markmap.md](roadmap.markmap.md): Single task source of truth & auto-generated Markmap.
