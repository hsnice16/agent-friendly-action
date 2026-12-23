import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { pathToFileURL } from "node:url";

import { COMMENT_MARKER } from "../src/diff";

const ENTRY = resolve("src/index.ts");
const TSX = pathToFileURL(require.resolve("tsx")).href;
const TOKEN = "ghs_fake_token_value";
const REPORT = "https://agentfriendlycode.com/score/github/acme/app";
const OWN_COMMENT = { id: 7, body: `${COMMENT_MARKER}\nold`, user: { login: "github-actions[bot]", type: "Bot" } };

type Options = {
  actor?: string;
  changed?: boolean;
  head?: string | null;
  isPrivate?: boolean;
  inputs?: Record<string, string>;
};

describe("the action", () => {
  let root: string;
  let server: Server;
  let base: string;
  let same: string;
  let better: string;
  let comments: unknown[];
  let writeStatus: number;
  let writes: { method?: string; url?: string; body: string }[];

  // A pre-commit hook exports GIT_INDEX_FILE and friends, which would point these git calls at the outer repo.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|GITHUB_|INPUT_)/.test(k)));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env, stdio: "pipe" }).toString().trim();
  const commit = (file: string) => {
    writeFileSync(join(root, file), "# Notes\n");
    git("add", ".");
    // A global commit.gpgsign would make the commit prompt for a signing key.
    git("-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-qm", file);
    return git("rev-parse", "HEAD");
  };

  before(async () => {
    root = mkdtempSync(join(tmpdir(), "afa-run-"));
    git("init", "-q", "-b", "main");
    base = commit("notes.txt");
    same = commit("more-notes.txt");
    better = commit("LICENSE");

    server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const reply = (status: number, data: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(data));
        };
        const denied = { message: "Resource not accessible by integration" };

        if (req.url === "/user") return reply(403, denied);
        if (req.method === "GET") return reply(200, comments);
        writes.push({ method: req.method, url: req.url, body: JSON.parse(body).body });
        return writeStatus < 300 ? reply(writeStatus, { id: 7 }) : reply(writeStatus, denied);
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  });

  after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });

  beforeEach(() => {
    comments = [];
    writes = [];
    writeStatus = 201;
  });

  // `inputs` carries what the runner would set after merging action.yml's defaults.
  async function run({ actor = "dev", changed = true, head = "acme/app", isPrivate = false, inputs = {} }: Options) {
    const sha = changed ? better : same;
    git("checkout", "-q", "--detach", sha);

    const event = join(root, ".git", "event.json");
    const summary = join(root, ".git", "summary.md");
    writeFileSync(summary, "");
    writeFileSync(
      event,
      JSON.stringify({
        repository: { full_name: "acme/app", private: isPrivate, name: "app", owner: { login: "acme" } },
        pull_request: { number: 3, base: { sha: base }, head: { sha, repo: head && { full_name: head } } },
      }),
    );

    const merged = { "agents-badge-token": "on", "github-token": TOKEN, comment: "always", ...inputs };
    const child = spawn(process.execPath, ["--import", TSX, ENTRY], {
      cwd: root,
      env: {
        ...env,
        GITHUB_ACTOR: actor,
        GITHUB_EVENT_PATH: event,
        GITHUB_REPOSITORY: "acme/app",
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_EVENT_NAME: "pull_request",
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        ...Object.fromEntries(Object.entries(merged).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])),
      },
    });

    let log = "";
    child.stdout.on("data", (d) => {
      log += d;
    });
    child.stderr.on("data", (d) => {
      log += d;
    });
    const code = await new Promise((done) => child.on("close", done));

    assert.doesNotMatch(log, new RegExp(TOKEN));
    return { code, log, summary: readFileSync(summary, "utf8") };
  }

  test("action.yml turns the action on when agents-badge-token is left out", () => {
    const input = /agents-badge-token:\n(?: {4}.*\n)+/.exec(readFileSync("action.yml", "utf8"))?.[0] ?? "";
    assert.match(input, /required: false/);
    assert.match(input, /default: "on"/);
  });

  test("comments with a link to the repo's report", async () => {
    const r = await run({});
    assert.equal(r.code, 0, r.log);
    assert.equal(writes[0]?.method, "POST");
    assert.ok(writes[0].body.includes(REPORT));
    assert.equal(r.summary, "");
  });

  test("keeps a private repo's name out of the comment", async () => {
    await run({ isPrivate: true });
    assert.equal(writes.length, 1);
    assert.doesNotMatch(writes[0].body, /acme/);
  });

  test("an existing workflow's marker still works, and an unset secret still means off", async () => {
    await run({ inputs: { "agents-badge-token": "enabled" } });
    assert.equal(writes.length, 1);

    const off = await run({ inputs: { "agents-badge-token": "" } });
    assert.equal(off.code, 0);
    assert.equal(writes.length, 1);
    assert.equal(off.summary, "");
  });

  test("a read-only token on a fork, deleted fork or Dependabot PR falls back to the summary", async () => {
    writeStatus = 403;
    for (const options of [{ head: "someone/app" }, { head: null }, { actor: "dependabot[bot]" }]) {
      const r = await run(options);
      assert.equal(r.code, 0, r.log);
      assert.ok(r.summary.includes("score diff") && r.summary.includes(REPORT));
      assert.doesNotMatch(r.log, /::(error|warning)/);
    }
  });

  test("a custom token that a fork PR doesn't receive falls back to the summary", async () => {
    const r = await run({ head: "someone/app", inputs: { "github-token": "" } });
    assert.equal(r.code, 0, r.log);
    assert.match(r.summary, /score diff/);
  });

  test("a same-repo job without the permission still fails, says why and keeps the report", async () => {
    writeStatus = 403;
    const r = await run({});
    assert.equal(r.code, 1);
    assert.match(r.log, /::error::.*pull-requests: write/);
    assert.match(r.summary, /score diff/);
  });

  test("other API errors still fail on a fork", async () => {
    writeStatus = 422;
    assert.equal((await run({ head: "someone/app" })).code, 1);
  });

  test("the default comments when nothing changed", async () => {
    await run({ changed: false });
    assert.equal(writes.length, 1);
  });

  test("on-change skips an unchanged PR and comments on a changed one", async () => {
    const inputs = { comment: "on-change" };
    const r = await run({ inputs, changed: false });
    assert.equal(r.code, 0, r.log);
    assert.equal(writes.length, 0);
    assert.match(r.summary, /No checks changed/);

    await run({ inputs });
    assert.equal(writes.length, 1);
  });

  test("on-change updates its comment when a later push undoes the change", async () => {
    comments = [OWN_COMMENT];
    writeStatus = 200;
    await run({ changed: false, inputs: { comment: "on-change" } });
    assert.equal(writes[0]?.method, "PATCH");
    assert.match(writes[0].body, /No checks changed/);
  });

  test("an unknown comment value warns and comments", async () => {
    const r = await run({ changed: false, inputs: { comment: "never" } });
    assert.equal(r.code, 0);
    assert.match(r.log, /::warning::/);
    assert.equal(writes.length, 1);
  });
});
