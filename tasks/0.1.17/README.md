# 0.1.17 — compare against the right base, and more files recognised

**Status**: shipped (2026-12-25)

Git hook scripts, monorepo packages and more file names now pass their checks. The report compares against the commit GitHub merged the pull request onto, not the older base in the event payload. The full list is in [CHANGELOG.md](../../CHANGELOG.md#0117---2026-12-25).

## Impact on existing workflows

No inputs change. Some scores rise because files the scorer missed are now found, and an empty `AGENTS.md` now lowers Pi's score even beside a full CLAUDE.md. Head and base are scored by the same version, so the upgrade alone shows no change on a pull request.
