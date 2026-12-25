import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

import { checkedOutSha, isSafeRef, mergedOnto, scoreAtRef } from "../src/score-tree";

describe("isSafeRef", () => {
  test("accepts SHAs and ordinary branch names", () => {
    for (const ref of ["a1b2c3d", "0123456789abcdef0123456789abcdef01234567", "main", "release/v1.2", "feat_x-y"]) {
      assert.equal(isSafeRef(ref), true, ref);
    }
  });

  test("accepts revision suffixes after a safe name", () => {
    for (const ref of ["HEAD~1", "HEAD~", "HEAD^", "HEAD^2", "main@{1}", "origin/main~3^2", "a1b2c3d~1"]) {
      assert.equal(isSafeRef(ref), true, ref);
    }
  });

  test("rejects option-shaped and malformed refs", () => {
    for (const ref of [
      "",
      "-h",
      "--upload-pack=touch /tmp/x",
      "a..b",
      "a//b",
      "main/",
      "x.lock",
      "a b",
      "a;b",
      "$(id)",
      "-HEAD~1",
      "~1",
      "main@{-1}",
      "main@{now}",
      "main~1 x",
      "x.lock~1",
    ]) {
      assert.equal(isSafeRef(ref), false, ref);
    }
  });

  test("scoreAtRef refuses an unsafe ref before running git", () => {
    assert.throws(() => scoreAtRef("--output=/tmp/pwn"), /unsafe ref/);
  });
});

type Git = (cwd: string, ...args: string[]) => string;

/** Runs `fn` with an origin holding `main` and `feat`, and restores the cwd and environment. */
function withOrigin(fn: (root: string, origin: string, git: Git, commit: string[]) => void): void {
  const root = mkdtempSync(join(tmpdir(), "afa-test-"));
  const git: Git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString().trim();
  // A global commit.gpgsign would make the commits prompt for a signing key.
  const identity = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
  const commit = [...identity, "commit", "-q", "--allow-empty", "-m"];
  const cwd = process.cwd();
  // A pre-commit hook exports GIT_INDEX_FILE and friends, which would point
  // these git calls at the outer repo.
  const hookEnv = Object.entries(process.env).filter(([k]) => k.startsWith("GIT_"));
  for (const [k] of hookEnv) delete process.env[k];

  try {
    const origin = join(root, "origin");
    git(root, "init", "-q", "-b", "main", origin);
    writeFileSync(join(origin, "README.md"), "# base\n");
    git(origin, "add", ".");
    git(origin, ...commit, "base");
    git(origin, "checkout", "-qb", "feat");
    git(origin, ...commit, "head");
    fn(root, origin, git, commit);
  } finally {
    process.chdir(cwd);
    Object.assign(process.env, Object.fromEntries(hookEnv));
    rmSync(root, { recursive: true, force: true });
  }
}

describe("scoreAtRef", () => {
  test("scores a branch that exists only on origin", () => {
    withOrigin((root, origin, git) => {
      git(root, "clone", "-q", "--depth=1", "--branch", "feat", `file://${origin}`, "work");
      process.chdir(join(root, "work"));
      assert.ok(scoreAtRef("main").signals.length > 0);
    });
  });

  test("leaves a full clone's history whole", () => {
    withOrigin((root, origin, git) => {
      git(root, "clone", "-q", "--branch", "feat", `file://${origin}`, "work");
      process.chdir(join(root, "work"));
      scoreAtRef("main");
      assert.equal(git(".", "rev-parse", "--is-shallow-repository"), "false");
    });
  });
});

describe("mergedOnto", () => {
  test("reads the base from the checked-out merge, in a shallow clone too", () => {
    withOrigin((root, origin, git, commit) => {
      const head = git(origin, "rev-parse", "feat");
      git(origin, "checkout", "-q", "main");
      git(origin, ...commit, "main moved on");
      const base = git(origin, "rev-parse", "main");
      git(origin, ...commit.slice(0, 6), "merge", "-q", "--no-ff", "-m", `parent ${head}`, "feat");
      git(root, "clone", "-q", "--depth=1", `file://${origin}`, "work");

      assert.equal(mergedOnto(head, join(root, "work")), base);
      assert.equal(mergedOnto(base, join(root, "work")), "");
      assert.equal(mergedOnto(undefined, join(root, "work")), "");
    });
  });
});

describe("checkedOutSha", () => {
  test("returns HEAD's SHA, or empty outside a repo", () => {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { stdio: "pipe" }).toString().trim();
    assert.equal(checkedOutSha(), head);

    const dir = mkdtempSync(join(tmpdir(), "afa-norepo-"));
    try {
      assert.equal(checkedOutSha(dir), "");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
