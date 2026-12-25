# AGENTS.md

Instructions for AI coding agents working on `agent-friendly-action`.

## What this project is

A GitHub Action that comments on each pull request with how it changes the repo's [Agent Friendly Code](https://agentfriendlycode.com) score. The scorer is vendored from [agent-friendly-code](https://github.com/hsnice16/agent-friendly-code), the source of truth, and bundled into `dist/` so the action never needs the website. [agent-friendly-skill](https://github.com/hsnice16/agent-friendly-skill) vendors the same scorer.

## Stack

- **Node 24** runtime — `action.yml` declares `runs.using: node24`. Local dev needs Node ≥ 20.9.0 (`engines.node`).
- **TypeScript** — strict mode.
- **`@actions/core`, `@actions/github`** — only first-party action utilities.
- **`@vercel/ncc`** — bundles `src/index.ts` + scorer into `dist/index.js`.
- **Biome** — formatter + linter (`biome.json`).
- **Lefthook** — pre-commit hooks (`lefthook.yml`).

## Layout

```text
action.yml              # Marketplace listing manifest. Lives at repo root (Marketplace requirement).
biome.json              # formatter + linter config
lefthook.yml            # pre-commit hooks
src/
  index.ts              # entry point — orchestration only
  diff.ts               # pure renderer: RepoScore × RepoScore → markdown (owns COMMENT_MARKER)
  comment.ts            # upsert of the action's own marked comment
  report-link.ts        # the comment's link to the website
  score-tree.ts         # git worktree mgmt + scoreRepo wrapper
  scoring/              # vendored from upstream lib/scoring/ (do not reformat — sync rule below)
  constants/            # vendored from upstream lib/constants/scoring.ts
dist/                   # bundled output (committed — this is what consumers run)
tests/                  # *.test.ts per src module; index.test.ts runs the action against a fake GitHub API
.github/                # CI and smoke workflows, Dependabot, SECURITY.md, issue/PR templates
tasks/
  <version>/            # one folder per release: a README, plus per-task files for multi-task releases
CHANGELOG.md            # consumer-facing release log
LICENSE                 # MIT
```

## Build + dev loop

```bash
npm install
npm run prepare-hooks   # once — installs lefthook git hooks
npm run typecheck
npm test
npm run build           # ncc → dist/
npm run format          # biome check --write (full repo)
npm run lint            # biome check (read-only)
```

`dist/` is **committed**: consumers run it. CI fails when it has drifted from `src/`.

## Conventions

- **Exact-pinned deps** in `package.json` (no `^`, no `latest`), so bundles are reproducible.
- **File length**: `src/**/*.ts` stays ≤ 300 lines (lefthook and CI).
- **No comments** explaining *what* the code does. Only *why* — the `COMMENT_MARKER` rationale in `src/diff.ts` is the model.
- **Vendored code is exempt** from Biome (`biome.json` excludes `src/scoring/` and `src/constants/`): upstream owns its style, so don't reformat it from an editor either.

## Versioning

Semver tags plus a floating major tag, like `actions/checkout@v7`. A precise tag (`v0.1.6`) never moves; the floating tag (`v0`, later `v1`) is repointed to the latest release of that major, and an old major's tag stays where it last pointed. Consumers use `@v0`, or a precise tag to opt out of updates.

Every release tag gets a dated `CHANGELOG.md` section (bullets moved out of `## [Unreleased]`); [CONTRIBUTING.md](./CONTRIBUTING.md#release-flow) has the steps, including the Marketplace release.

## Self-containment rule

The action must keep working with no network access to the [agent-friendly-code](https://github.com/hsnice16/agent-friendly-code) web app. Bundle whatever scoring code is required. The web app is **not** contacted at runtime. If a future runtime weights endpoint ships (upstream `1.0.0/03`), it must be a strict enhancement: behind a feature toggle, with the bundled defaults still serving when the network is unavailable.

## Vendored scorer (sync rule)

`src/scoring/` and `src/constants/` are vendored copies of `lib/scoring/` and `lib/constants/scoring.ts` from the upstream [`agent-friendly-code`](https://github.com/hsnice16/agent-friendly-code) repo. There is no automatic sync — when upstream changes a signal, weight, or `scorer.ts` shape, those changes are copied here by hand and logged under `## [Unreleased]` in `CHANGELOG.md`.

Upstream's [`AGENTS.md` → Sibling repos](https://github.com/hsnice16/agent-friendly-code/blob/main/AGENTS.md#sibling-repos) owns the propagation rule. On drift, upstream wins, **except** for the deliberate prunes below.

**Local prunes from upstream** (intentional, do not re-add on sync):

- `src/constants/scoring.ts` — only `SCORE_THRESHOLD_MID`, `SCORE_THRESHOLD_GOOD`, and `DEFAULT_SUGGESTION_LIMIT` are kept. Every other upstream constant sizes website UI (pagination, list limits, search length); nothing in `lib/scoring/` imports them.
- `src/scoring/weights.ts` — `MODEL_BY_ID` (a `Record<ModelId, ModelProfile>`) is dropped; the action iterates `MODELS` and never indexes by id, and ncc does not tree-shake the eager `Object.fromEntries` call.

When syncing upstream changes, copy the substantive change (new signal, weight tweak, scoring-logic edit) and re-apply these prunes on top.

If upstream publishes the scorer as a package, depend on it and delete the vendored copy.

## Security

The action runs on PR content, so treat the scored tree as untrusted:

- Never execute anything from it. The scorer only reads files, doesn't follow symlinks out of the tree or descend into linked folders in its walks, and caps each read at 1 MiB.
- Text from the tree (file names in check details) goes into the comment as a code span (`codeSpan` in `src/diff.ts`), never raw Markdown.
- Only a comment that starts with the marker and is by the token's own account is edited; an installation token can't tell its login, so any bot account matches (`isOwnComment` in `src/comment.ts`).
- `base-ref` is validated and passed to git after `--end-of-options` (`isSafeRef` in `src/score-tree.ts`).
- The token is used only for the GitHub API and never logged. `agents-badge-token` is an on/off switch, not a credential.
- A repo's name goes into a website link only when GitHub says it is public (`reportLink` in `src/report-link.ts`); unknown counts as private.
- Never recommend `pull_request_target` with a checkout of the PR: a run whose token can't comment writes to the job summary instead.

Report a vulnerability as [`.github/SECURITY.md`](./.github/SECURITY.md) says, not in a public issue.
