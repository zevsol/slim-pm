---
name: slim-pm
description: Zero-dependency, local-first AI project management & doc-guard skill. Use when initializing a lightweight project doc structure, querying the next unblocked task (`slim-pm next`), adding/splitting/updating prioritized tasks (`tasks.json` + auto-generated Markmap), routing QA findings, or guarding against spec bloat and scope conflicts. Skip for trivial one-line bug fixes or pure internal refactors.
---

# slim-pm: Lightweight PM & Doc Guard

Keep context windows clean, prevent spec bloat, and maintain one shared source of truth between AI agents and humans.

## 1. Read Less, Save Tokens

1. Run `slim-pm next --json` (using the CLI invocation order below) before starting work to get the next unblocked task without reading full backlogs.
2. Read only `docs/project/overview.md` and the single contract/note relevant to the current task.
3. Never scan `docs/_archive/` or `docs/source/` unless the user explicitly points to a legacy section.
4. Do not scan `docs/project/reports/` by default. Read only a report named by the user or explicitly referenced by the current task or document.
5. Trivial bug fixes or pure internal refactors do **not** require touching `decisions.md` or creating new tasks.

## 2. Single-Source Routing & Line Caps

| Artifact | Purpose & Hard Cap | Script / Rule |
|---|---|---|
| `docs/project/overview.md` | Goals, stack, stage gates, non-goals (<= 80 lines) | Sync when scope or gates change |
| `docs/project/decisions.md` | Append-only ADR log (4–5 lines per entry, no status!) | Append decision; add `Linked Task: <id>` and optional `Approved By: @handle · Agent (model/session)` (never fabricate IDs) |
| `docs/project/tasks.json` | **Single source** for status, priority (`P0/P1/P2`) & deps | Mutate only via `slim-pm` CLI |
| `docs/project/roadmap.markmap.md` | Auto-generated Markmap mindmap | **Never edit by hand**; rebuilt by `slim-pm` |
| `docs/project/notes/<id>.md` | Scratch notes for an active `doing` task (<= 50 lines) | Create on demand; never pre-create for `todo` |
| `docs/project/reports/*.md` | Long investigations and architecture reviews (no line cap) | Create on demand. Task links must resolve inside the workspace. |

### Key CLI Commands (`<slim-pm> <cmd>`)
> **CLI Invocation Order** (pick the first available):
> 1. `./node_modules/.bin/slim-pm <cmd>` — project-local bin (Node projects using `npm i -D slim-pm`, no global install needed)
> 2. `slim-pm <cmd>` — global CLI (`npm i -g slim-pm`, recommended for all-language repos and offline/sandboxed environments)
> 3. `npx slim-pm <cmd>` — fallback when not pre-installed (may fail in restricted or offline sandboxes)
>
> **Missing CLI / Node.js 18+ Guard**: Requires **Node.js 18+** (runtime only; works in any repo without `package.json`). If `slim-pm` is not installed (and `npx` cannot run), **stop and ask the user to install it via `npm i -g slim-pm`** (or `npm i -D slim-pm` in a Node project); if `node` is missing or `< 18`, ask the user to install/upgrade Node.js 18+. **Never hand-edit `docs/project/tasks.json` or `docs/project/roadmap.markmap.md`.**

- `init [--project "<name>"]`: Initialize `docs/project/` from starter templates.
- `doctor [--json] [--strict] [--root <path>] [--dir <subpath>]`: Run read-only task validation, document link, line cap, decision ID, and Markmap sync checks. Warnings exit successfully by default; `--strict` treats warnings as failures.
- `next [--json]`: Show unblocked `doing`/`todo` leaf tasks sorted by `doing -> P0 > P1 > P2`; JSON includes an assigned leaf's `assignee`.
- `list [todo|doing|review|done|blocked|dropped] [--priority P0|P1|P2] [--tag <tag>] [--assignee <name>] [--search <kw>]`: Print filtered task tree.
- `add <parentId|root> "<title>" [--priority P0|P1|P2] [--depends id1,id2] [--tags a,b] [--doc "..."] [--note "..."] [--assignee <name|none>]`: Add child task (`P2.1` -> `P2.2`).
- `import <file|-> --parent <parentId|root> [--format auto|md|json] [--doc <path>] [--dry-run] [--json] [--expected-updated-at <iso>]`: Import generic Markdown checkbox trees or JSON tasks (`-` reads stdin); `--doc` fills only top-level nodes without a doc, and `--dry-run` previews parsed tasks and IDs without writing files.
- `edit <id> [--title "..."] [--tags a,b|none] [--doc "...|none"] [--priority ...] [--note "..."] [--assignee <name|none>] [--fold|--unfold]`: Edit parent or leaf task; assignee applies to leaves only.
- `remove <id> [--force]`: Delete task (requires `--force` for subtrees or referenced deps).
- `set <id> <todo|doing|review|done|blocked|dropped> [--priority P0|P1|P2|none] [--depends a,b|none] [--note "..."] [--assignee <name|none>]`: Update leaf task & rebuild Markmap.
- `split <id> "<sub1>" "<sub2>"`: Convert a coarse leaf task into numbered subtasks.
- `set` / `add` / `import` / `edit` / `remove` / `split` accept optional `--expected-updated-at <iso>` from the current `tasks.json`. On mismatch, refresh and retry rather than overwriting another writer's changes. Use `--assignee none` or an empty value to clear a claim.
- `ui [--port 4173]`: Launch the zero-dependency local web console.

## 3. QA-to-Task Routing

- **Small bug in current `doing` task**: Fix immediately in-place; do **not** pollute `tasks.json`.
- **Deferred QA item / new idea**: Route into `tasks.json` under its matching parent node via `slim-pm add` with `P0` (blocker), `P1` (stage must-have), or `P2` (deferred polish). Never maintain a second todo table.

## 4. Boundary Guard (Stop & Propose Options)

Stop and ask the user before editing if any of these occur:
1. **Invariant / Contract Conflict** with existing rules or accepted behavior.
2. **Scope Creep** touching explicitly deferred items in `overview.md`.
3. **Undefined High-Cost Rule** not covered in `overview.md`.
4. **Line-Cap Overflow** (`overview.md > 80`, contract spec `> 150`, or `notes/<id>.md > 50`).

Use this concise format:
```text
[Boundary Guard · <Conflict/Scope/Undefined/Cap>]
Issue: <1-sentence blocker & affected file>
Option A (Recommended): <lighter approach + trade-off>
Option B: <heavier approach + cost>
Confirm A or B before updating docs and tasks.
```

## 5. Hygiene

- Keep `tasks.json` notes concise (`what + boundary + how to verify`, ~30-60 chars).
- Default AI status handoff is `todo -> doing -> review -> done`: run real build/typecheck/tests and observe output, then set the task to `review` (`slim-pm set <id> review --note "..."`) so a human can review before closing (`review` does not unlock `dependsOn` downstream tasks).
- Never mark a task `done` unilaterally without human approval or explicit user authorization (e.g., user asks to skip review or auto-advance).
- **Default stop line (hard brake)**: After verification passes and `set <id> review` is run, stop in the local uncommitted workspace for human diff review. Never run `git commit`, `git push`, open a PR, or mark `done` without explicit authorization in the current turn.
- For cross-module or ambiguous tasks, briefly align a plan before editing; do not write scratch plan files into the repository.
