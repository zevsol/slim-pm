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
