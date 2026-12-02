# Decision & Change Log (Append-Only)

> Rule: Append 3-5 lines at the bottom only when locking scope, architecture, or changing rules. Never store execution status here; link follow-up work to `tasks.json` via `Linked Task: <id>`.

## Entry Template

```markdown
### DEC-XXX | YYYY-MM-DD | <Short Title>
- **Decision**: <What was decided>
- **Reason**: <One-sentence rationale>
- **Linked Task**: <e.g. P1.1 / none>
- **Approved By**: <Optional: @github-handle · Agent (model/session)>
```

---

### DEC-001 | {{DATE}} | Initialize slim-pm lightweight workflow
- **Decision**: Adopt flat `tasks.json` + auto-generated Markmap + concise `overview.md` + append-only `decisions.md` with hard line caps.
- **Reason**: Minimize AI context token burn while keeping humans and agents synchronized.
- **Linked Task**: `P1.1`
