import { strict as assert } from "node:assert";
import { describe, test } from "node:test";

import { COMMENT_MARKER, codeSpan, hasChanges, renderDiffComment } from "../src/diff";
import type { ModelScore, RepoScore } from "../src/scoring/scorer";
import type { SignalResult } from "../src/scoring/signals/types";

const LINK = "[Report](https://example.com)";

function model(id: string, score: number, label = id): ModelScore {
  return { modelId: id as ModelScore["modelId"], modelLabel: label, score, contributions: [] };
}

function signal(id: string, pass: number, detail = "fixture", label = id): SignalResult {
  return { id, label, pass, detail };
}

function repoScore(overall: number, modelScores: ModelScore[], signals: SignalResult[]): RepoScore {
  return { overall, modelScores, signals };
}

describe("renderDiffComment", () => {
  test("includes the HTML marker so the comment can be edited later", () => {
    const r = repoScore(50, [model("claude-code", 50, "Claude Code")], [signal("ci", 1)]);
    const out = renderDiffComment(r, r, LINK);

    assert.ok(out.startsWith(COMMENT_MARKER));
  });

  test("formats a negative overall delta with a leading minus and bold", () => {
    const base = repoScore(80, [model("claude-code", 80, "Claude Code")], [signal("ci", 1)]);
    const head = repoScore(75.9, [model("claude-code", 75.9, "Claude Code")], [signal("ci", 0.5)]);
    const out = renderDiffComment(base, head, LINK);

    assert.match(out, /\*\*-4\.1\*\*/);
    assert.match(out, /80\.0 → 75\.9/);
  });

  test("formats a zero delta as ±0.0 (no bold)", () => {
    const r = repoScore(72, [model("claude-code", 72, "Claude Code")], [signal("ci", 1)]);
    const out = renderDiffComment(r, r, LINK);

    assert.match(out, /±0\.0/);
  });

  test("renders a per-model row for every model present in either side", () => {
    const base = repoScore(70, [model("claude-code", 70, "Claude Code"), model("cursor", 70, "Cursor")], []);
    const head = repoScore(72, [model("claude-code", 80, "Claude Code"), model("devin", 64, "Devin")], []);
    const out = renderDiffComment(base, head, LINK);

    assert.match(out, /\| Claude Code \|/);
    assert.match(out, /\| Cursor \|/);
    assert.match(out, /\| Devin \|/);
  });

  test("lists changed signals sorted by absolute delta", () => {
    const base = repoScore(0, [], [signal("ci", 1, "ci was here"), signal("tests", 1, "tests passed")]);
    const head = repoScore(0, [], [signal("ci", 0, "ci removed"), signal("tests", 0.5, "tests partial")]);

    const out = renderDiffComment(base, head, LINK);
    const ciIdx = out.indexOf("**ci**");
    const testsIdx = out.indexOf("**tests**");

    assert.ok(ciIdx > 0 && testsIdx > 0);
    assert.ok(ciIdx < testsIdx, "expected larger-delta signal (ci) listed before smaller (tests)");
  });

  test("notes 'no checks changed' when both sides match", () => {
    const r = repoScore(50, [model("claude-code", 50, "Claude Code")], [signal("ci", 1), signal("tests", 1)]);
    const out = renderDiffComment(r, r, LINK);

    assert.match(out, /No checks changed/);
  });

  test("treats a signal missing from base as base=0", () => {
    const base = repoScore(0, [], []);
    const head = repoScore(0, [], [signal("ci", 1, "added")]);

    const out = renderDiffComment(base, head, LINK);
    assert.match(out, /\*\*ci\*\* ↑ 0\.00 → 1\.00/);
  });
});

describe("signal detail escaping", () => {
  const changed = (detail: string) =>
    renderDiffComment(repoScore(0, [], []), repoScore(0, [], [signal("tests", 1, detail)]), LINK);

  test("renders a detail as a code span", () => {
    assert.match(changed("Test files detected (a.test.ts)"), /— `Test files detected \(a\.test\.ts\)`$/m);
  });

  test("neutralises Markdown, HTML and mentions from file names", () => {
    const out = changed("Found /<img src=x onerror=alert(1)> [x](https://evil) @team");
    assert.match(out, /— `Found \/<img src=x onerror=alert\(1\)> \[x\]\(https:\/\/evil\) @team`$/m);
  });

  test("keeps an HTML comment opener or closer inside the span", () => {
    const out = changed(`--> ${COMMENT_MARKER} <!--`);
    assert.match(out, /— `--> <!-- agent-friendly-action --> <!--`$/m);
    assert.equal(out.indexOf(COMMENT_MARKER), 0);
  });

  test("outgrows backtick runs and pads edge backticks", () => {
    assert.equal(codeSpan("a`b``c"), "```a`b``c```");
    assert.equal(codeSpan("`x"), "`` `x ``");
  });

  test("keeps the list item on one line", () => {
    assert.equal(codeSpan("a\nb\r\n- c"), "`a b - c`");
    assert.equal(codeSpan(""), "");
  });
});

describe("per-agent check results", () => {
  const agents = [model("claude-code", 0, "Claude Code"), model("cursor", 0, "Grok Build")];
  const withByModel = (pass: number, byModel?: Record<string, number>): SignalResult => ({
    ...signal("agent_skills", pass, "fixture", "Skills"),
    ...(byModel ? { byModel } : {}),
  });

  test("names an agent whose own result did not follow the shared move", () => {
    const base = repoScore(0, agents, [withByModel(0)]);
    const head = repoScore(0, agents, [withByModel(1, { "claude-code": 0 })]);

    assert.match(
      renderDiffComment(base, head, LINK),
      /\*\*Skills\*\* ↑ 0\.00 → 1\.00 \(Claude Code unchanged at 0\.00\) — `fixture`$/m,
    );
  });

  test("lists a check that moved only for some agents", () => {
    const base = repoScore(0, agents, [withByModel(1, { "claude-code": 0 })]);
    const head = repoScore(0, agents, [withByModel(1)]);
    const out = renderDiffComment(base, head, LINK);

    assert.match(out, /\*\*Skills\*\* — Claude Code ↑ 0\.00 → 1\.00 — `fixture`$/m);
    assert.doesNotMatch(out, /No checks changed/);
  });

  test("ignores a per-agent result that stayed the same on both sides", () => {
    const r = repoScore(0, agents, [withByModel(1, { "claude-code": 0 })]);

    assert.match(renderDiffComment(r, r, LINK), /No checks changed/);
  });
});

describe("hasChanges", () => {
  const agents = [model("claude-code", 0, "Claude Code")];

  test("ignores a detail that changed without the result", () => {
    const base = repoScore(0, agents, [signal("size", 1, "120 files")]);
    const head = repoScore(0, agents, [signal("size", 1, "121 files")]);
    assert.equal(hasChanges(base, head), false);
  });

  test("sees a shared move and a move for one agent only", () => {
    const base = repoScore(0, agents, [signal("ci", 1)]);
    assert.equal(hasChanges(base, repoScore(0, agents, [signal("ci", 0)])), true);
    assert.equal(hasChanges(base, repoScore(0, agents, [{ ...signal("ci", 1), byModel: { "claude-code": 0 } }])), true);
  });
});
