## Summary

<!-- Concise summary of what this PR changes and why. -->

- Related Issue / Task ID / Decision: <!-- e.g. Closes #12, Task P8.1, DEC-009 -->

## Type of Change

- [ ] `feat`: New feature
- [ ] `fix`: Bug fix
- [ ] `docs`: Documentation only
- [ ] `refactor`: Code refactoring (no functional change)
- [ ] `test`: Adding or updating tests
- [ ] `chore` / `ci`: Build, tooling, workflow, or maintenance

## Verification

<!-- Paste the exact commands run and observed output summary. -->

- `npm run check`: <!-- e.g. exited 0 -->
- `npm test`: <!-- e.g. X/X tests passed -->
- `npm pack --dry-run`: <!-- confirm only runtime files are included -->

## Checklist

- [ ] Branched from up-to-date `main` (not committed directly to `main`)
- [ ] PR title follows Conventional Commits (`<type>(<scope>): <summary>`)
- [ ] Zero runtime dependencies preserved (`package.json` `dependencies: {}`)
- [ ] Files use LF line endings (`.gitattributes`)
- [ ] If `docs/project/tasks.json` changed, ran `node scripts/pm.mjs build` to sync `docs/project/roadmap.markmap.md`
