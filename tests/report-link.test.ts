import { strict as assert } from "node:assert";
import { describe, test } from "node:test";

import { reportLink } from "../src/report-link";

const repo = { owner: "acme", repo: "secret-app" };
const serverUrl = "https://github.com";

describe("reportLink", () => {
  test("links a public repo to its own report", () => {
    assert.match(
      reportLink(repo, { serverUrl, isPrivate: false }),
      /\(https:\/\/agentfriendlycode\.com\/score\/github\/acme\/secret-app\)$/,
    );
  });

  test("never names a repo that is private, of unknown visibility, or on another server", () => {
    for (const visibility of [
      { serverUrl, isPrivate: true },
      { serverUrl, isPrivate: undefined },
      { serverUrl: "https://github.acme.example", isPrivate: false },
    ]) {
      const link = reportLink(repo, visibility);
      assert.match(link, /\(https:\/\/agentfriendlycode\.com\/check\)$/);
      assert.doesNotMatch(link, /acme|secret-app/);
    }
  });
});
