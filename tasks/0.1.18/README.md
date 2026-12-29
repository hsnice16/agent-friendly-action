# 0.1.18 — bounded on linked folders

**Status**: shipped (2026-12-29)

## What shipped

- The scorer lists a folder once however many symlinks reach it. Once per link, a small repo of links took over a minute.
- A `.gitignore` line `ignore` can't compile is dropped, so the size check still runs.
