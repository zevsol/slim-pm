# Architecture Contract — slim-pm (P8.9)

> Binding cross-task contract (<= 150 lines). Notes hold execution detail only; on conflict this file wins.
> Change via a new `DEC-XXX` + edit here. Owner of each rule is the task that implements it.

## 1. `tasks.json` Schema (v1, additive only)

`version` stays `1`: every new field is optional and old files load unchanged. No migration step.

| Field | Level | Written by | `next --json` | `GET /api/tasks` | Owner |
|---|---|---|---|---|---|
| `updatedAt` | file | every mutation | no | yes | P8.1 (done) |
| `purgedIds[]` | file | `remove --purge` | no | no | P9.7 |
| `id` / `parent` / `title` / `fold` | node | add/edit/split/import | id, title | yes | core |
| `status` / `priority` / `dependsOn` | leaf | set/edit | yes | yes | core |
| `note` / `tags[]` | node | add/edit/set | yes | yes | core |
| `doc` (`string \| string[]`) | node | add/edit/set | yes | yes | core / P9.4 |
| `assignee` | leaf | add/edit/set | yes (if set) | yes | P8.1 (done) |
| `createdAt` / `updatedAt` | node | see §2.3 | **no** | yes | P9.8 |
| `deletedAt` / `deletedReason` / `deletedByParent` | node | remove/restore | **no** (excluded) | yes | P9.7 |
| `archivedAt` | node, `archive.json` only | archive | n/a | yes (`archivedRoots`) | P8.4 |

**Dual `updatedAt` rule**: file-level `data.updatedAt` is the *only* optimistic-lock version
(`--expected-updated-at`, HTTP 409). Node-level `updatedAt` is display-only and MUST NOT be used for concurrency.

**Multi-doc `doc` rule (P9.4)**: backward-compatible `string | string[]` (max 5 entries; index `0` is primary; CLI `--doc a,b` + `edit --add-doc/--remove-doc`). List row & Markmap show primary + `+N`; UI auto-classifies chips by prefix (`DEC-` / `notes/` / contract / doc) with a drawer multi-chip picker & primary pin.

## 2. Lifecycle Interaction Matrix

### 2.1 ID allocation — IDs are never reused
- Allocator scans: hot `tasks.json` (incl. soft-deleted nodes) + `archive.json` + file-level `purgedIds[]`.
- `remove --purge` appends every purged ID (whole subtree) to `purgedIds[]`.
- Reason: `decisions.md` `Linked Task` and notes reference IDs forever; reuse silently corrupts history.
- Today's `nextChildId` scans hot only — fix lands in P8.4 (archive) and P9.7 (purge); a regression test is mandatory.

### 2.2 State predicates (single implementation in `tasks-core.mjs`)
| Predicate | Definition |
|---|---|
| `isDeleted(n)` | `n.deletedAt` present (own or cascaded) |
| `isCountable(leaf)` | `!isDeleted` and `status !== "dropped"` → counts in progress denominator |
| `isSatisfied(depId)` | target is hot `done`, OR archived `done`. Soft-deleted / `review` / `dropped` / missing → **not satisfied** |
| `isReady(leaf)` | `!isDeleted`, status `todo`/`doing`, every dep `isSatisfied` |
| `isArchivable(stage)` | top-level; every non-deleted leaf is `done` or `dropped` (soft-deleted leaves are ignored) |

- Depending on a soft-deleted task **blocks** (fail-safe); `doctor` warns `dep-on-deleted` with fix hint (restore or edit deps).
- Depending on archived `dropped` / non-`done` → treated as not satisfied + `doctor` warning.
- Archiving a stage carries its soft-deleted nodes into `archive.json` unchanged (history kept); `unarchive` restores as-is.

### 2.3 Node timestamp events (P9.8)
| Operation | `createdAt` | node `updatedAt` |
|---|---|---|
| add / import / split (new children) | set | set |
| set / edit / note / split (leaf → parent) / add (leaf → parent) | — | touched node only, no ancestor cascade |
| remove (soft) / restore | — | touched node + every cascaded descendant |
| archive / unarchive | — | **unchanged** (location move; `archivedAt` set/cleared) |
| purge | n/a (node gone) | n/a |

### 2.4 Read paths
- `next --json`, `list` (default), waves (P8.11), Focus queue: hot file, `isDeleted` excluded.
- `list --deleted|--all` (P9.7), `list --archived` (P8.4): opt-in only.
- Archive file is read lazily (only when it exists) for: dep satisfaction, ID allocation, doctor, `/api/tasks`.
- **`notes/` lifecycle & virtual grouping**: disk stays flat (`docs/project/notes/<id>.md`, no per-stage subdirs so `doc` links never break) with strict `doing`-only on-demand creation. Completed stage notes are archived/cleaned via `P8.4` / `P7.1`; `P9.3` Docs sidebar auto-groups `notes/` by stage prefix (`P8`/`P9`) and active (`doing`/`todo`, expanded) vs `done` (collapsed).

## 3. Backend Modules (`scripts/lib/*.mjs`, P8.5)

Strict one-way layering **L2 → L1c → L1b → L1a → L0**; no cycles; each module <= 600 lines (soft 400).

| Layer | Module | Moves from current `pm.mjs` | Later extended by |
|---|---|---|---|
| L0 | `util.mjs` | `fail`, `nowLocalIso`, `normalize*`, `escapeInline`, `parseFlags`, constants | — |
| L0 | `fs-paths.mjs` | `resolvePaths`, `writeFileAtomic`, `pathIsInside`, `countFileLines`, `getPackageVersion` | P8.6 (root/worktree lookup, single version) |
| L1a | `tasks-core.mjs` | `loadData`, `validateData`, `buildTree`, `getReadyLeaves`, `formatReadyTask`, `serializeNextPayload`, `checkExpectedVersion`, `nextChildId`, `insertAfterSubtree` | P9.8 → P9.7 → P8.4 |
| L1a | `agent-env.mjs` (new) | — (imports L0 only, never `tasks-*`) | P8.10 |
| L1b | `markmap.mjs` | `renderMarkmap`, `formatTitle`, `formatMarkmapTags` (imports L1a and shared L0 helpers) | — |
| L1b | `docs.mjs` | `parseDecisionsMarkdown`, `appendDecision`, `listProjectDocs`, `readSafeProjectDoc`, `detectDefaultActor` (imports L1a) | P9.2, P9.3 |
| L1c | `tasks-ops.mjs` | `initProject`, `saveAndBuild`, `applySetStatus`, `applySetNote`, `appendTask`, `applyAddTask`, `applyEditTask`, `applyRemoveTask`, `applySplitTask` | P9.8 → P9.7 → P8.4 |
| L1c | `import.mjs` | `detectImportFormat`, `parseMarkdownImport`, `parseJsonImport`, `applyImportTasks` (imports L1a/L1c) | — |
| L1c | `plan.mjs` (new) | — | P8.11 waves / critical path / batch deps |
| L2 | `doctor.mjs` | `runDoctor`, `inspect*`, `printDoctorReport` | P8.6, P8.8, P8.10, P8.11 |
| L2 | `install.mjs` | `installSkill`, `parseSkillMarkdown`, `renderCursorRule`, targets | P8.7 (recursive copy) |
| L2 | `server.mjs` | `startUiServer`, `assertSafePostRequest`, `readJsonBody`, `sendJson`, `serializeTreeForApi`, `loadUiHtml` | P8.7, P8.10, P8.4 |
| L2 | `cli.mjs` | `main`, `printHelp`, `printTree` | all CLI tasks |

- `scripts/pm.mjs` becomes a thin entry (`import { main } from "./lib/cli.mjs"`), kept as the published bin.
- Same-layer composition follows `import → tasks-ops`, `cli → server / install / doctor`, and `server → install`.
- **Multi-file syntax check**: upgrade `package.json` `"check"` to validate `scripts/pm.mjs` + all `scripts/lib/*.mjs`, and switch `.github/workflows/ci.yml` & `publish.yml` from `node --check scripts/pm.mjs` to `npm run check`.
- **Doctor check composition (strict `L2 → L1 → L0`, zero reverse deps)**: each `L1` domain module exports
  pure check function(s) (e.g. `getDoctorChecks()`); `L2` `doctor.mjs` statically aggregates them in a
  declarative list so P8.6 / P8.8 / P8.10 / P8.11 never collide in one function or import `L2` from `L1`.
- **Server route table**: `server.mjs` dispatches via a `{ "METHOD /path": handler }` map; new routes are additive rows.
- Tests split per domain: `test/{tasks,import,doctor,install,server,ui}.test.mjs` + `test/helpers.mjs`.

## 4. Frontend Modules (P8.7 → P9.12 → P9.x)

- P8.7 is a zero-behavior split (`resources/ui.html` shell + `resources/ui/styles/*.css` + `resources/ui/js/**`);
  **L4** (`app.js`, `actions.js`, `task-actions.js`) → **L3** (shell, views, drawer/modals/command-center) → **L2** (`shared/*`) → **L1** (`model/*`) → **L0** (`base/*`), enforced with component-owned templates & cycle/size gates in `tools/check.mjs` (`DEC-022`).
- Styles load in cascade order: `styles/{tokens,layout,components,tasks,decisions,docs,drawer,dialogs,command-center}.css`.
- P9.12 replaces visual tokens + shell (3-zone sidebar) **without** touching view logic; later P9.x tasks edit isolated modules.

| Module | First owner | Later edits |
|---|---|---|
| `styles/{tokens,layout}.css`, `shell.js`, `sidebar.js` | P8.7 | P9.12 (rewrite) |
| `shared/feedback.js` (toast, sync/pending states) | P8.7 | P9.9 → consumed by all later P9.x |
| `drawer.js`, `drawer/*`, `modals.js`, `modals/*` | P8.7 | P9.4 → P9.6, P9.7 |
| `views/{stages,stage-card,markmap,focus,by-tag}.js`, `metrics.js`, `filters.js` | P8.7 | P9.10, P9.8, P9.7, P8.4 |
| `views/decisions.js`, `views/docs.js` | P8.7 | P9.2, P9.3 |
| `command-center.js`, `commands/*` | P8.7 | P9.5 |
| `base/*`, `model/*`, `shared/*`, `app.js`, `actions.js`, `task-actions.js` | P8.7 | extended per P9.x / P8.4 |
| `views/agent-env.js` (new) | P9.13 | — |
| `views/waves.js` (new) | P9.14 | — |

Red lines (all modules): native ESM with `.js` suffix, zero CDN/framework/bundler, LF, escaped dynamic HTML,
CSRF on `POST /api/*`, EN/ZH parity, no native `alert/confirm/prompt`.

## 5. Agent Environment Contract (P8.10 / P9.13)

- Registry is **data** (array of `{ agent, kind, scope, glob, parser }`), one entry per official path,
  each with an official-doc URL comment. Unverifiable paths are not shipped.
- Read-only, allowlist extraction; never return raw JSON/TOML, env values, headers, tokens, or `.env` content.
- Home-dir reads are limited to registry paths; no recursive home scan; symlinks resolved via `realpath`
  and deduplicated; results never written to disk.
- `agents --json` and `/api/agent-env` share one serializer; `next --json` is untouched.

## 6. Execution Waves (after P8.9 `done`)

| Wave | Tasks | Notes |
|---|---|---|
| 1 | P8.5 | sole gate; lands §3 layout |
| 2 | P8.6 · P8.7 · P8.8 · P8.11 | parallel-safe via doctor registry + file ownership |
| 3 | P8.10 · P9.12 | P9.12 needs Stitch prototypes from the human (no Stitch tool in agents) |
| 4 | P9.9 · P9.2 · P9.3 · P9.11 | |
| 5 | P9.4 · P9.5 · P9.8 · P9.10 · P9.13 · P9.14 | P9.8 first in the schema chain |
| 6 | P9.6 · P9.7 | P9.7 after P9.8 (schema chain) |
| 7 | P8.4 | after P9.7 + P9.8 |
| 8 | P7.4 → P7.5 → P7.1 → P7.2 → P7.3 → P4.4 | release; P10.1 after P7.3 |
