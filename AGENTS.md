# Agent Guidelines (`slim-pm`)

All AI coding agents working in this repository must follow these rules before reading deeply, planning, or editing files.

## 1. Task-First Workflow (Mandatory)

- Run `node scripts/pm.mjs next --json` before starting work to inspect active and unblocked tasks.
- Every non-trivial change must have a task in `docs/project/tasks.json` **before** implementation:
  - Claim an existing task: `node scripts/pm.mjs set <id> doing`
  - Or create one first: `node scripts/pm.mjs add <parentId> "<title>" --priority P0|P1|P2 --note "..."`
  - After real checks pass, hand off as `review`: `node scripts/pm.mjs set <id> review --note "<what + verified>"`
  - Split non-trivial execution into 3 stages: (1) research / brief Plan when ambiguous or cross-module (keep scratch plans out of the repo); (2) local implementation + real verification + `set <id> review` (**default stop line**); (3) commit / push / PR (**human-triggered after local diff review**).
  - **Never mark a task `done` unilaterally** — `done` is reserved for human approval (after PR/UI review) or explicit user authorization.
- Never hand-edit `docs/project/tasks.json` or `docs/project/roadmap.markmap.md` — mutate only via `node scripts/pm.mjs`.
- Append architectural or workflow decisions to `docs/project/decisions.md` (append-only, 3–5 lines; never fabricate `Approved By` or store status there).

## 2. GitHub Flow & Multi-Agent Git Hygiene

- `main` is the single long-lived release-ready branch. **NEVER commit or push directly to `main`.**
- Before making any edit, run `git status --short` and `git branch --show-current`:
  - Sync from latest `main`: `git fetch origin && git checkout main && git pull --ff-only origin main`
  - Create a short-lived branch: `feat/<task-id>-<slug>`, `fix/<slug>`, `docs/<slug>`, `refactor/<slug>`, `test/<slug>`, or `chore/<slug>`.
- **Multi-agent collision rule**: If the working tree has unrelated uncommitted changes or is checked out on another task's branch, **STOP and ask the user** before switching branches or modifying files.
- When parallel work is needed without disturbing the active branch, use an isolated worktree: `git worktree add -b <branch> .worktrees/<slug> main` (`.worktrees/` is gitignored).
- **Default local uncommitted hard brake**: After verification passes and `set <id> review` is run, **STOP in the local uncommitted working tree** so the human can review diffs in IDE Source Control. **NEVER auto-run `git commit`, `git push`, or open a PR** without explicit user authorization in the current turn (even when authorized to commit/PR, still hand off as `review`, never `done`).
- Open PRs against `main` using `.github/PULL_REQUEST_TEMPLATE.md` with a Conventional Commits PR title (`<type>(<scope>): <summary>`). PRs merge via **Squash and Merge**.
- Never run destructive Git commands (`git reset --hard`, `git push --force`, `git clean -fd`) without explicit user approval.

## 3. Architectural Red Lines

- **Zero runtime dependencies**: `package.json` `"dependencies"` must stay `{}`. Use Node.js `>= 18` built-in `node:*` modules only.
- **Backend modules**: Keep `scripts/pm.mjs` as the thin CLI entry. Follow the one-way layers in `docs/project/architecture.md` §3. Keep each backend module at 600 lines or fewer and aim for 400. Add doctor checks in their domain modules and register them in `doctor.mjs`. Add HTTP endpoints to the route table in `server.mjs`. Keep tests in the matching domain suite.
- **Self-contained Web UI**:
  - Keep `resources/ui.html` as the shell, with local CSS links and one native ESM entry. Component modules own their Drawer and Dialog templates. Keep theme tokens first, then shell layout, shared components and feature styles. Preserve the cascade, including responsive overrides.
  - Use one-way imports under `resources/ui/js/`: L4 app and action composition → L3 shell, views and feature components → L2 shared UI → L1 model, API and selectors → L0 constants, translation and escaping. Layers can also import lower layers directly. Same-layer edges are limited to the composition rules in `tools/check.mjs`.
  - Keep project snapshots, workspace state and component drafts with their owners. Pass named actions and read interfaces into components. Browser globals are host interfaces only.
  - Use static relative imports with explicit `.js` suffixes, with zero cycles. Aim for 400 lines per module and enforce 600 as the maximum. `npm run check` validates syntax, imports and module size.
  - Use native CSS and pure **LF**. Keep zero external URLs, CDNs, remote fonts, runtime dependencies and build tools. Preserve EN/ZH parity and avoid native `alert` / `confirm` / `prompt`.
  - Use text DOM APIs or context-appropriate escaping for dynamic content. Preserve CSRF checks on `POST /api/*` and the file-level optimistic version for task writes. Serve UI assets through the allowlisted local `/assets/ui/*` route and include them in the portable runtime.
- **Cross-platform safety**: Enforce LF line endings per `.gitattributes` and use `node:path` rather than POSIX path assumptions.
- **Clean npm package**: Preserve `package.json` `"files"` whitelist — never expose `docs/`, `test/`, `.github/`, `AGENTS.md`, or `CONTRIBUTING.md` in `npm pack`.

## 4. Document Audience Boundaries & Local Traceability

- `README.md` / `README.zh-CN.md`: For **external human users** (quickstart, value, screenshots — no dev logs or internal AI jargon).
- `SKILL.md`: For **AI agents using `slim-pm`** inside user projects (CLI usage & Doc Guard SOP).
- `AGENTS.md` / `CONTRIBUTING.md`: For **AI agents & contributors developing this repo**.
- `docs/project/*`: Public dogfooding roadmap (`overview.md <= 80` lines; `notes/<id>.md <= 50` lines on demand for `doing` tasks only).
- `docs/project/reports/*.md`: Create on demand for long investigations and architecture reviews. No line cap. Skip scanning this directory and read only named or explicitly referenced reports.
- **Local prototypes (`docs/*.html`)**: Kept on local disk for design traceability and excluded via `.gitignore` — **NEVER delete local `docs/*.html` files** unless explicitly instructed.

## 5. Boundary Guard (Stop & Propose A/B Options)

Stop and ask the user before editing if you encounter:
1. Conflict with existing invariants or `decisions.md` contracts.
2. Scope creep into deferred items listed in `docs/project/overview.md` §3.
3. Undefined high-cost behavior, line-cap overflow (`overview.md > 80`, `notes/*.md > 50`), or dirty-branch conflict with another agent.

## 6. Mandatory Verification Before `review` or PR

Run all of the following and observe real passing output before marking a task `review` or opening a PR:

```bash
node --check scripts/pm.mjs
npm run check          # On Windows PowerShell: npm.cmd run check
node --test
npm pack --dry-run      # On Windows PowerShell: npm.cmd pack --dry-run
```

If `docs/project/tasks.json` changed, also verify `node scripts/pm.mjs build` succeeds.
