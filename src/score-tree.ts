import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as core from "@actions/core";
import { type RepoScore, scoreRepo } from "./scoring/scorer";

export function scoreCurrentTree(): RepoScore {
  return scoreRepo(process.cwd());
}

export function checkedOutSha(cwd = process.cwd()): string {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd, stdio: "pipe" });
  return r.status === 0 ? r.stdout.toString().trim() : "";
}

/** The base commit of a checked-out merge of `headSha`, which is what a pull_request run checks out; empty otherwise. */
export function mergedOnto(headSha: string | undefined, cwd = process.cwd()): string {
  // cat-file, not rev-parse HEAD^1: a shallow clone hides the parents from revision syntax.
  const r = spawnSync("git", ["cat-file", "commit", "HEAD"], { cwd, stdio: "pipe" });
  if (r.status !== 0 || !headSha) return "";

  const [header] = r.stdout.toString().split("\n\n", 1);
  const [base, merged] = [...header.matchAll(/^parent ([0-9a-f]+)$/gm)].map((m) => m[1]);
  return merged === headSha ? base : "";
}

// `base-ref` is a workflow input and may be a branch name or a revision like
// `HEAD~1`, so a SHA-only check would break it. What must never pass is a
// leading "-" (git would read it as an option); `--end-of-options` below is the
// second guard.
const REVISION = /^(?!-)(?!.*\.\.)(?!.*\/\/)([A-Za-z0-9._/-]+)((?:~\d*|\^\d*|@\{\d+\})*)$/;

export function isSafeRef(ref: string): boolean {
  const name = REVISION.exec(ref)?.[1];
  return name !== undefined && !name.endsWith("/") && !name.endsWith(".lock");
}

export function scoreAtRef(ref: string): RepoScore {
  if (!isSafeRef(ref)) {
    throw new Error(`refusing to check out unsafe ref ${JSON.stringify(ref.slice(0, 100))}`);
  }

  const path = mkdtempSync(join(tmpdir(), "agent-friendly-base-"));

  try {
    const added = tryWorktreeAdd(path, ref);

    if (!added) {
      // --depth on a full clone would cut its history short for the job's later steps.
      const depth = isShallow() ? ["--depth=1"] : [];
      const fetched = spawnSync("git", ["fetch", "--no-tags", ...depth, "--end-of-options", "origin", ref], {
        stdio: "pipe",
      });

      if (fetched.status !== 0) {
        throw new Error(`git fetch ${ref} failed: ${stderr(fetched)}`);
      }

      // A fetched branch lands in FETCH_HEAD, not under its own name.
      const retried = tryWorktreeAdd(path, "FETCH_HEAD");
      if (!retried) {
        throw new Error(`git worktree add failed for ${ref} after fetch`);
      }
    }

    return scoreRepo(path);
  } finally {
    cleanupWorktree(path);
  }
}

function isShallow(): boolean {
  const r = spawnSync("git", ["rev-parse", "--is-shallow-repository"], { stdio: "pipe" });
  return r.stdout?.toString().trim() === "true";
}

function tryWorktreeAdd(path: string, ref: string): boolean {
  const result = spawnSync("git", ["worktree", "add", "--detach", "--end-of-options", path, ref], {
    stdio: "pipe",
    // No check reads an LFS file, and each download spends the repo owner's LFS bandwidth.
    env: { ...process.env, GIT_LFS_SKIP_SMUDGE: "1" },
  });

  if (result.status === 0) {
    return true;
  }

  core.debug(`worktree add ${ref} → ${path} failed: ${stderr(result)}`);
  return false;
}

function cleanupWorktree(path: string): void {
  spawnSync("git", ["worktree", "remove", "--force", path], { stdio: "pipe" });

  try {
    rmSync(path, { recursive: true, force: true });
  } catch {
    // Best effort; a leftover temp dir is harmless.
  }
}

function stderr(r: { stderr: Buffer | string | null }): string {
  if (!r.stderr) {
    return "";
  }

  return (typeof r.stderr === "string" ? r.stderr : r.stderr.toString()).slice(0, 400);
}
