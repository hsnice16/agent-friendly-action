# agent-friendly-action

GitHub Action that checks AI agent readiness on every pull request: it comments with how the PR changes the repo's [Agent Friendly Code](https://agentfriendlycode.com) score — _"this PR drops your Claude Code score by 4.1 points because it removed CI config."_

## What it does

On every pull request, the action:

1. Scores the PR head (the checked-out tree) and the base commit (in a temporary `git worktree`) with the bundled scorer.
2. Posts one comment with the overall and per-agent change and the checks that moved, and edits that same comment on later pushes. On a public repo it links to the repo's full report; a private repo's name is never put in a link.

It reads files only — nothing from the PR is executed — and calls no server besides the GitHub API. The [checks](https://agentfriendlycode.com/check) and [per-agent weights](https://agentfriendlycode.com/methodology) are the same as on the website.

## Install

Walkthrough and FAQ: <https://agentfriendlycode.com/action>.

```yaml
# .github/workflows/agent-friendly.yml
name: Agent-friendly score diff

on:
  pull_request:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

# Two runs at once could each post a comment.
concurrency:
  group: agent-friendly-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  score-diff:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: hsnice16/agent-friendly-action@v0
        with:
          comment: on-change
```

No secret is needed. `comment: on-change` skips pull requests that change no check; leave it out to get a comment on every one. When no comment is posted, the report is in the run's job summary.

`fetch-depth: 0` keeps the base commit local; without it the action fetches it from `origin`, which on a private repo needs the default `persist-credentials: true`.

### Pull requests from forks

GitHub gives these runs a [read-only token](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request), so the action can't comment. It writes the same report to the job summary and the check passes. Dependabot pull requests are treated the same way when their token is read-only.

Don't switch to `pull_request_target` to get the comment. GitHub [warns against](https://docs.github.com/en/actions/reference/security/secure-use) checking out a pull request's code under that trigger, because it runs with a write token and your secrets.

## Inputs

| Input                | Required | Default               | Description                                                              |
| -------------------- | -------- | --------------------- | ------------------------------------------------------------------------ |
| `comment`            | no       | `always`              | `always`, or `on-change` to start a comment only when a check changed. An existing comment is updated either way. |
| `github-token`       | no       | `${{ github.token }}` | Posts and edits the comment. A GitHub App installation token or a PAT also works. |
| `base-ref`           | no       | the commit the PR is merged onto | A branch, tag, SHA or revision such as `HEAD~1` to compare against instead. |
| `agents-badge-token` | no       | `on`                  | On/off switch for template repos, not a credential. |

## Template repos

To ship this workflow in a template without it running in every copy, pass `agents-badge-token: ${{ secrets.AGENTS_BADGE_TOKEN }}`. The action then does nothing until a repo sets that secret to any value. Fork pull requests get no secrets, so it stays off there too.

## Self-contained

The scorer is vendored from [`agent-friendly-code`](https://github.com/hsnice16/agent-friendly-code) and bundled into `dist/`, so the action keeps working if the website is down.

## Related

- [`agent-friendly-code`](https://github.com/hsnice16/agent-friendly-code) — the website and the canonical scorer.
- [`agent-friendly-skill`](https://github.com/hsnice16/agent-friendly-skill) — the same scorer in your editor; scores the local repo and recommends a model class. Install: `npx skills add hsnice16/agent-friendly-skill#v0`. Details: <https://agentfriendlycode.com/skill>.

## Changelog

[`CHANGELOG.md`](./CHANGELOG.md).

## Sponsor

[github.com/sponsors/hsnice16](https://github.com/sponsors/hsnice16).

## License

[MIT](./LICENSE)
