# 0.1.16 — no secret needed, and forks no longer fail

**Status**: shipped (2026-12-23)

`agents-badge-token` is optional, `comment: on-change` quiets pull requests that change no check, and runs whose token can't comment write the report to the job summary. The full list is in [CHANGELOG.md](../../CHANGELOG.md#0116---2026-12-23).

## Impact on existing workflows

A workflow that passes `agents-badge-token` behaves as before, and an unset secret still keeps the action off. No scores change.
