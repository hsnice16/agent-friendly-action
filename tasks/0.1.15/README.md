# 0.1.15 — score each agent on the files it reads

**Status**: shipped (2026-12-19)

Mirrors the upstream [`agent-friendly-code`](https://github.com/hsnice16/agent-friendly-code) per-agent scoring of `agents_md` and `agent_skills`. The full list is in [CHANGELOG.md](../../CHANGELOG.md#0115---2026-12-19).

## Impact on PR comments

Scores move for repos whose instruction files or skill folders only some agents read. A CLAUDE.md-only repo drops for Codex, Kimi Code CLI and Gemini CLI; Claude Code now weighs `.claude/skills/` (0.4) and stops reading AGENTS.md when a CLAUDE.md exists. "Checks that changed" names agents whose result moved differently from the shared one.
