const SITE_URL = "https://agentfriendlycode.com";

export type RepoVisibility = { serverUrl: string; isPrivate: unknown };

// The link puts the repo's name in a request to a public site, so it needs an
// explicit `private: false`. GitHub Enterprise Server sends that for repos the
// internet can't see, hence the server check.
export function reportLink(repo: { owner: string; repo: string }, { serverUrl, isPrivate }: RepoVisibility): string {
  if (isPrivate !== false || serverUrl !== "https://github.com") {
    return `[What each check looks for](${SITE_URL}/check)`;
  }

  // Same form as upstream's `liveScorePath`: the host segment is `github`, not `github.com`.
  const path = ["github", repo.owner, repo.repo].map(encodeURIComponent).join("/");
  return `[Full report for the default branch](${SITE_URL}/score/${path})`;
}
