# slim-pm

English | [简体中文](./README.zh-CN.md)

**Zero-dependency, local-first project management + Doc Guard for AI Coding Agents.**

One portable Node.js CLI (stdlib only) + one concise `SKILL.md` that keeps AI coding agents focused without MCP servers, SQLite/Go binaries, SaaS accounts, or bloated Markdown PRDs.

## 2-Step Quickstart

Requires **Node.js 18+** runtime only (zero third-party `dependencies`). Works in **any repository** (Python, Go, Rust, Java, etc.) — no `npm install` or project `package.json` required.

### Step 1 — Install

```bash
npm i -g slim-pm && slim-pm install
```

| Mode | Best for | Setup | CLI Invocation |
|---|---|---|---|
| **Global CLI (Recommended)** | Any language repo (Python, Go, Rust, Java, etc.) & offline / sandboxed AI agents | `npm i -g slim-pm && slim-pm install` | `slim-pm <cmd>` |
| **Project DevDependency** | Node.js projects (no global install, version-pinned per repo) | `npm i -D slim-pm && ./node_modules/.bin/slim-pm install` | `./node_modules/.bin/slim-pm <cmd>` |
| **Zero-install (`npx`)** | Quick tryout or one-off setup | `npx slim-pm install` (or `npx github:zevsol/slim-pm install`) | `npx slim-pm <cmd>` |

- `slim-pm install` writes only a thin `SKILL.md` (for `.agents/` or `.claude/`) or `.cursor/rules/slim-pm.mdc`, automatically detecting agent folders in your workspace (defaulting to `.agents/skills/slim-pm/`).
- Installed instructions tell AI agents to invoke commands in priority order: `./node_modules/.bin/slim-pm` > `slim-pm` > `npx slim-pm` (and to ask you to run `npm i -g slim-pm` if missing — never hand-editing `tasks.json`).
- Also works with community skill installers (`npx skills add zevsol/slim-pm`), or run `slim-pm init` directly.

### Step 2 — Ask Your AI

Tell your AI coding agent:

> `"Use slim-pm to initialize this project"`

Humans never need to memorize CLI flags — open `docs/project/roadmap.markmap.md` to view the auto-folded mindmap, or launch the built-in local web console:

```bash
slim-pm ui
```

## Why `slim-pm`?

| Tool | Zero Deps | Token Cost | Human Visuals (Markmap + Web UI) | Doc Bloat Guard |
|---|---|---|---|---|
| **Beads (`bd`)** | Needs binary/SQLite/Dolt | Very low | CLI only | No |
| **Task Master** | Needs npm + MCP + LLM key | Medium | CLI / MCP only | No |
| **OpenSpec / Spec Kit** | CLI / templates | Low–Medium | Markdown files only | Partial / No hard line cap |
| **`slim-pm`** | **Yes (Node stdlib only)** | **Very low** (`next --json`) | **Auto Markmap + Local Web UI** | **Yes (80/150/50 line caps + A/B stop gate)** |

## Core Principles & Features

- **Single Source of Truth (`tasks.json`)**: Flat tree where only leaf nodes store `status`, `priority` (`P0`/`P1`/`P2`), and `dependsOn`. Parent progress aggregates automatically and dependency cycles are rejected.
- **Token-Saving `next --json`**: Returns only unblocked `doing`/`todo` leaf tasks sorted by priority (`doing -> P0 > P1 > P2`) so AI agents never scan the full backlog.
- **Dual Human Views (Zero Drift)**: Every task mutation atomically rebuilds `roadmap.markmap.md` (folding completed branches with `<!-- markmap: fold -->`) and syncs with the built-in `ui` web console.
- **Doc Guard & Append-Only Decisions (`decisions.md`)**: Separates immutable decisions from task status, enforces `overview.md <= 80` and `notes/*.md <= 50` line caps, and triggers an A/B stop gate on scope creep.

<details>
<summary>CLI Reference (for AI agents &amp; power users)</summary>

> Invoke with `./node_modules/.bin/slim-pm`, global `slim-pm`, or `npx slim-pm`.

```bash
# Install thin skill/rules into AI agent directories
slim-pm install [--target auto|agents|claude|cursor|all] [--global] [--force] [--dry-run]

# Initialize docs/project/ in a workspace
slim-pm init [--project "My App"] [--force]

# Query unblocked tasks (AI-friendly compact JSON)
slim-pm next --json

# Print full task tree (optionally filtered by status, priority, tag, or keyword)
slim-pm list [todo|doing|review|done|blocked|dropped] [--priority P0|P1|P2] [--tag ui] [--search auth]

# Add a subtask (auto-increments ID: P1 -> P1.1, P1.2...)
slim-pm add P1 "Implement auth flow" --priority P0 --depends P1.1 --tags auth,api --doc "docs/auth.md" --note "JWT + smoke test"

# Edit any task (title, tags, linked doc, priority, note, fold)
slim-pm edit P1.1 --tags auth,core --doc "DEC-002" --note "Updated scope"

# Remove a task (--force deletes subtrees and cleans dangling dependsOn)
slim-pm remove P1.3 [--force]

# Update leaf status / priority / dependencies & rebuild Markmap
slim-pm set P1.1 review --note "Verified locally"

# Split a coarse leaf task into numbered subtasks
slim-pm split P1.2 "Write API test" "Verify build"

# Validate tasks.json and rebuild roadmap.markmap.md
slim-pm build

# Run read-only project health & doc-guard checks
slim-pm doctor [--json] [--strict]

# Start local single-page Web UI (default: http://127.0.0.1:4173)
slim-pm ui [--port 4173]
```

Global options: `--root <workspacePath>`, `--dir <subpath>` (default `docs/project`), `-h`/`--help`, `-v`/`--version`.

</details>

## Repository Structure

```text
slim-pm/
├── package.json              # Zero-dependency npm bin ("slim-pm")
├── SKILL.md                  # Agent SOP & Doc Guard rules
├── scripts/
│   └── pm.mjs                # Self-contained Node stdlib CLI & Web UI
└── resources/
    ├── overview.template.md
    ├── decisions.template.md
    └── tasks.template.json
```

## License

MIT
