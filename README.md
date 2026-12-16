# slim-pm

English | [简体中文](./README.zh-CN.md)

**Zero-dependency, local-first project management + Doc Guard for AI Coding Agents.**

One portable Node.js CLI (stdlib only) + one concise `SKILL.md` that keeps AI coding agents focused without MCP servers, SQLite/Go binaries, SaaS accounts, or bloated Markdown PRDs.

## 2-Step Quickstart

Requires **Node.js 18+** runtime only (zero third-party `dependencies`). Works in **any repository** (Python, Go, Rust, Java, etc.) — no `npm install` or project `package.json` required.

### Step 1 — Install

```bash
npx slim-pm install
```

- Automatically detects `.agents/`, `.claude/`, or `.cursor/` in your workspace (or defaults to `.agents/skills/slim-pm/`).
- Also works with `npx github:zevsol/slim-pm install` (without npm registry publication) and community skill installers (`npx skills add zevsol/slim-pm`), or run `npx slim-pm init` directly.

### Step 2 — Ask Your AI

Tell your AI coding agent:

> `"Use slim-pm to initialize this project"`

Humans never need to memorize CLI flags — open `docs/project/roadmap.markmap.md` to view the auto-folded mindmap, or launch the built-in local web console:

```bash
npx slim-pm ui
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

```bash
# Install skill/rules into AI agent directories
npx slim-pm install [--target auto|agents|claude|cursor|all] [--global] [--force] [--dry-run]

# Initialize docs/project/ in a workspace
npx slim-pm init [--project "My App"] [--force]

# Query unblocked tasks (AI-friendly compact JSON)
npx slim-pm next --json

# Print full task tree (optionally filtered by status, priority, tag, or keyword)
npx slim-pm list [todo|doing|review|done|blocked|dropped] [--priority P0|P1|P2] [--tag ui] [--search auth]

# Add a subtask (auto-increments ID: P1 -> P1.1, P1.2...)
npx slim-pm add P1 "Implement auth flow" --priority P0 --depends P1.1 --tags auth,api --doc "docs/auth.md" --note "JWT + smoke test"

# Edit any task (title, tags, linked doc, priority, note, fold)
npx slim-pm edit P1.1 --tags auth,core --doc "DEC-002" --note "Updated scope"

# Remove a task (--force deletes subtrees and cleans dangling dependsOn)
npx slim-pm remove P1.3 [--force]

# Update leaf status / priority / dependencies & rebuild Markmap
npx slim-pm set P1.1 done --note "Verified locally"

# Split a coarse leaf task into numbered subtasks
npx slim-pm split P1.2 "Write API test" "Verify build"

# Validate tasks.json and rebuild roadmap.markmap.md
npx slim-pm build

# Start local single-page Web UI (default: http://127.0.0.1:4173)
npx slim-pm ui [--port 4173]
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
