# Working together

[Team guide](README.md) · [Current tasks](docs/STATUS.md) · [Verification](docs/TESTING.md)

## Before writing code

1. Read the task and its acceptance check. Agree on an owner and record the task ID, owner and branch in the status document or linked issue.
2. Run `git status --short --branch`. Preserve any local changes. Start from the team's current setup snapshot and use a descriptive branch such as `feature/F01-api-health`.
3. For a change shared by frontend and backend, review the [API proposal](docs/API.md) together first. For analysis work, agree on a data source, quality checks and expected result before adjusting thresholds.

## Before sharing a change

- Keep the change focused. Run relevant checks from [Testing](docs/TESTING.md). Report skipped checks and the reason.
- Check `git diff --check`, `git status --short` and `git diff --cached`. Stage intended paths individually. Include the npm lockfile if frontend dependencies changed.
- Keep `.env`, tokens, passwords, local environments, farm coordinates, personal photos and raw downloads out of the commit. Use synthetic fixtures. The ignore rules do not cover every file format.
- Document changes to setup, contracts or outputs in the same pull request. Record decisions in [DECISIONS.md](docs/DECISIONS.md) and completed milestones in [CHANGELOG.md](CHANGELOG.md).
- Keep work in this repository. Do not copy the older project's data or treat its tests as results for this one.

## Pull request or handoff template

```markdown
### Task and owner
Task ID, contributor, branch or commit, review needed

### What changed
Farmer-visible behaviour, affected files, and any configuration or migration

### Evidence
Commands run and results, fixture or observation date, screenshots if relevant

### Open issues
Known limitation, blocked dependency, or unverified assumption

### Next handoff
One concrete next task, owner if assigned, and how to check it
```

If a credential or private boundary is accidentally shared, notify the maintainer privately, revoke or rotate exposed credentials and coordinate removal. Never paste a secret into an issue to explain the problem.
