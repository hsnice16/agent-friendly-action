import * as core from "@actions/core";
import * as github from "@actions/github";

import { type UpsertResult, upsertCommentByMarker } from "./comment";
import { hasChanges, renderDiffComment } from "./diff";
import { reportLink } from "./report-link";
import { checkedOutSha, mergedOnto, scoreAtRef, scoreCurrentTree } from "./score-tree";

async function run(): Promise<void> {
  // action.yml's default fills in an omitted input, so empty means a workflow
  // passed a secret that isn't set: the documented way to stay off.
  if (!core.getInput("agents-badge-token")) {
    core.info("agents-badge-token is empty, so the action is off. Remove that input to turn it on.");
    return;
  }

  const { eventName, payload, repo } = github.context;
  if (eventName !== "pull_request" && eventName !== "pull_request_target") {
    core.info(`event '${eventName}' is not a pull request; exiting.`);
    return;
  }

  const pr = payload.pull_request;
  if (!pr) {
    core.warning("no pull_request payload on the event; exiting.");
    return;
  }

  // The payload's base can be older than the base branch commit GitHub merged the PR onto;
  // comparing against it would credit the base branch's own changes to the PR.
  const baseSha: string = core.getInput("base-ref") || mergedOnto(pr.head?.sha) || pr.base?.sha || "";
  if (!baseSha) {
    core.warning("could not resolve PR base SHA; exiting.");
    return;
  }

  // pull_request_target checks out the base branch, which would be scored as the head.
  if (eventName === "pull_request_target" && checkedOutSha() !== pr.head?.sha) {
    core.warning("pull_request_target: the PR head is not checked out; exiting. Use the pull_request trigger.");
    return;
  }

  core.info(`scoring head (${shortSha(pr.head?.sha)}) vs base (${shortSha(baseSha)})`);

  const headScore = scoreCurrentTree();
  const baseScore = scoreAtRef(baseSha);

  const overallDelta = (headScore.overall - baseScore.overall).toFixed(1);
  core.info(`overall: ${baseScore.overall.toFixed(1)} → ${headScore.overall.toFixed(1)} (Δ ${overallDelta})`);

  const link = reportLink(repo, { serverUrl: github.context.serverUrl, isPrivate: payload.repository?.private });
  const body = renderDiffComment(baseScore, headScore, link);

  // GitHub gives these runs a read-only token and no secrets, which a
  // contributor can't fix. A deleted fork has no head repo.
  const restricted =
    pr.head?.repo?.full_name !== payload.repository?.full_name || github.context.actor === "dependabot[bot]";

  const token = core.getInput("github-token", { required: !restricted });
  if (!token) {
    core.info("no github-token on this run; the report is in the job summary.");
    await writeSummary(body);
    return;
  }

  let result: UpsertResult;
  try {
    result = await upsertCommentByMarker({
      body,
      token,
      repo: repo.repo,
      owner: repo.owner,
      issueNumber: pr.number,
      updateOnly: commentMode() === "on-change" && !hasChanges(baseScore, headScore),
    });
  } catch (err) {
    if ((err as { status?: number }).status !== 403) throw err;

    await writeSummary(body);
    if (!restricted) {
      throw new Error(
        `GitHub refused the comment (${(err as Error).message}). Give the job \`pull-requests: write\`. The report is in the job summary.`,
      );
    }

    core.info("the token can't comment on this pull request; the report is in the job summary.");
    return;
  }

  if (result.action === "skipped") {
    core.info("no check changed, so no comment was posted; the report is in the job summary.");
    await writeSummary(body);
    return;
  }

  core.info(`comment ${result.action} (id=${result.id})`);
}

function commentMode(): "always" | "on-change" {
  const mode = core.getInput("comment") || "always";
  if (mode === "always" || mode === "on-change") return mode;

  core.warning(`comment must be "always" or "on-change", not ${JSON.stringify(mode)}; using "always".`);
  return "always";
}

async function writeSummary(body: string): Promise<void> {
  try {
    await core.summary.addRaw(body, true).write();
  } catch (err) {
    // Some self-hosted and local runners have no summary file.
    core.warning(`could not write the job summary: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function shortSha(sha: string | undefined): string {
  return sha ? sha.slice(0, 7) : "unknown";
}

run().catch((err) => {
  core.setFailed(err instanceof Error ? err.message : String(err));
});
