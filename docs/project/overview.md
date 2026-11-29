# Project Overview — slim-pm (Source of Truth)

> Keep <= 80 lines. Aligns goals, stack, acceptance gates, and non-goals.

## 1. Positioning & Tech Stack

- **Goal**: Zero-dependency, local-first project management + Doc Guard for AI Coding Agents.
- **Distribution**: Dual-mode repo — standard Agent Skill (`SKILL.md` + `scripts/pm.mjs` + `resources/`) and zero-dep npm CLI (`npx slim-pm` or `npx github:zevsol/slim-pm`).
- **Tech Stack**: Node.js >= 18 ESM, built-in stdlib only (`node:fs`, `node:http`, `node:path`, `node:url`, `node:os`, `node:test`).
- **Current Stage**: `P4` (Release & CI Preparation) -> `todo`.

## 2. Stage Acceptance Gates (Real Verification Required)

| Stage | Definition of Done (Observed Output Required) |
|---|---|
| `P1` Setup & Scope | `docs/project/` initialized via `pm.mjs`; `node --check scripts/pm.mjs` and `next --json` pass |
| `P2` CLI & Install | `package.json` (`dependencies: {}`) passes `npm pack --dry-run`; `slim-pm install` verified on `agents`/`claude`/`cursor`/`all` |
| `P3` Docs & Tests | Concise `README.md` + `README.zh-CN.md` + `SKILL.md` synced; `node --test` passes all CLI/cycle/install/UI API tests |
| `P4` Release & CI | GitHub Actions passes; npm package name & metadata locked; `BOOTSTRAP.md` cleaned with approval; GitHub/npm release verified |

## 3. Hard Boundaries & Deferred Scope

- **Non-Negotiable Constraints**:
  1. **Zero dependencies**: `package.json` `dependencies` stays `{}`; Node.js stdlib only; `scripts/pm.mjs` stays self-contained.
  2. **Token minimalism**: Flat `tasks.json`, compact `next --json`, hard doc caps (`overview.md <= 80`, contracts `<= 150`, `notes/*.md <= 50`).
  3. **Single source of truth**: Only leaf nodes in `tasks.json` hold status/priority/deps; `decisions.md` is append-only with no status; `roadmap.markmap.md` is auto-generated only.
  4. **Human-friendly, zero cognitive load**: 2-step quickstart in README; complex CLI flags stay in `SKILL.md` / collapsed reference.
  5. **Real verification**: Never mark a task `done` without running checks and observing real output.
- **Explicitly Deferred (`P9` / Later)**:
  - External databases (SQLite/Dolt), Go/Rust binaries, build bundlers.
  - MCP Server, LLM API calls inside CLI, multi-agent roleplay workflows.
  - Heavy multi-file proposal/spec ceremonies per change.
  - Cloud sync, SaaS accounts, or heavy UI i18n (`--lang zh` only if kept minimal).

## 4. `notes/<id>.md` On-Demand Rule

- Create `docs/project/notes/<id>.md` (<= 50 lines) only when an active `doing` task needs scratch context beyond a one-line `tasks.json` note.

## 5. Entry Points

- [decisions.md](decisions.md): Append-only ADR log.
- [tasks.json](tasks.json) / [roadmap.markmap.md](roadmap.markmap.md): Single task source of truth & auto-generated Markmap.
