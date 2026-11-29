# Project Overview (Source of Truth)

> Keep this file concise (<= 80 lines). It aligns goals, stack, acceptance gates, and explicit non-goals so AI agents do not scan bloated specs or drift out of scope.

## 1. Positioning & Tech Stack

- **Goal**: <One-sentence summary of what this project builds and its core user loop.>
- **Tech Stack**: <Frontend / Backend / Storage / Runtime baseline.>
- **Current Stage**: `P1` (Setup & Scope) -> `todo`.

## 2. Stage Acceptance Gates (Real Verification Required)

| Stage | Definition of Done (Observed Output Required) |
|---|---|
| `P1` Setup & Scope | Boundaries locked; repo skeleton builds & typechecks cleanly |
| `P2` Core Loop | End-to-end core flow verified manually or via automated test |

## 3. Hard Boundaries & Deferred Scope

- **Non-Negotiable Constraints**:
  1. Single source of truth for contracts/schemas.
  2. Do not claim a task `done` without running real checks.
- **Explicitly Deferred (`P9` / Later)**: <List out-of-scope features here to prevent scope creep.>

## 4. `notes/<id>.md` On-Demand Rule

- Only create `notes/<id>.md` (<= 50 lines) when an active `doing` task needs implementation scratch notes or debugging context that does not fit in a one-line `tasks.json` note.
- Never pre-create empty notes for future `todo` stages.

## 5. Entry Points

- [decisions.md](decisions.md): Append-only decision & change log (ADR).
- [tasks.json](tasks.json) / [roadmap.markmap.md](roadmap.markmap.md): Single task source of truth & auto-generated Markmap mindmap.
