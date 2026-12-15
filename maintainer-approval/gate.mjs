// SPDX-License-Identifier: Apache-2.0

// Only a login that appears as a link to a GitHub profile counts. A bare
// "[@someone]" in prose must never widen the approver set.
const MAINTAINER_RE =
  /\[@([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\]\(https:\/\/github\.com\//g;

// States that express a standing position. COMMENTED and PENDING leave a
// reviewer's earlier approval intact, which is how GitHub itself treats them.
const DECISIVE_STATES = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);
// GitHub's numeric IDs for gator-review-bot[bot] and web-flow.
export const GATOR_BOT_ID = 363243726;
export const WEB_FLOW_ID = 19864447;
const GATOR_LOGIN = "gator-review-bot[bot]";

export function parseMaintainers(markdown) {
  return new Set(
    [...markdown.matchAll(MAINTAINER_RE)].map((m) => m[1].toLowerCase()),
  );
}

// The latest decisive review for each login, ordered by review id rather
// than by the order the pages arrived in.
export function latestDecisiveReviews(reviews) {
  const positions = new Map();
  const sorted = [...reviews].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  for (const review of sorted) {
    const state = String(review.state ?? "").toUpperCase();
    const login = String(review.user?.login ?? "").toLowerCase();
    if (DECISIVE_STATES.has(state) && login) positions.set(login, review);
  }
  return positions;
}

export function approvers(reviews) {
  const logins = new Set();
  for (const [login, review] of latestDecisiveReviews(reviews)) {
    if (review.state.toUpperCase() === "APPROVED") logins.add(login);
  }
  return logins;
}

// `pages` are GraphQL responses for the PR's commits. Returns why the commits
// don't verify, or null when the list is complete and every commit is a
// signed maintainer commit.
export function commitProblem(pages, maintainers, headSha) {
  const commits = new Map();
  let snapshot = null;
  let total = 0;
  for (const page of pages) {
    const pr = page.data?.repository?.pullRequest;
    if (page.errors || !pr || pr.headRefOid !== headSha) {
      return "Could not verify PR commits for the approved head";
    }
    const current = `${pr.baseRefOid} ${pr.commits.totalCount}`;
    if (snapshot !== null && snapshot !== current) {
      return "PR commit list changed while verifying Gator approval";
    }
    snapshot = current;
    total = pr.commits.totalCount;
    for (const { commit } of pr.commits.nodes) {
      if (commits.has(commit.oid)) {
        return "Duplicate commit while verifying Gator approval";
      }
      commits.set(commit.oid, commit);
    }
  }
  if (snapshot === null || commits.size !== total || !commits.has(headSha)) {
    return "Could not verify the complete PR commit list for Gator approval";
  }

  for (const [oid, commit] of commits) {
    const author = String(commit.author?.user?.login ?? "").toLowerCase();
    const committer = commit.committer?.user ?? {};
    const signature = commit.signature ?? {};
    const signer = signature.signer?.databaseId;
    // GitHub-signed web commits can have no mapped committer. Verify the
    // web-flow signer explicitly instead of trusting a raw committer email.
    const webCommit =
      commit.committedViaWeb === true &&
      signature.wasSignedByGitHub === true &&
      signer === WEB_FLOW_ID;
    const maintainerCommitter =
      maintainers.has(String(committer.login ?? "").toLowerCase()) &&
      signer != null &&
      signer === committer.databaseId;
    if (
      !maintainers.has(author) ||
      signature.isValid !== true ||
      !(webCommit || maintainerCommitter)
    ) {
      return `Commit ${oid.slice(0, 12)} is not a verified maintainer commit`;
    }
  }
  return null;
}

// True when Gator's latest decisive review approves `headSha`, so the commit
// history is worth fetching.
export function gatorApprovedHead(reviews, headSha) {
  const review = latestDecisiveReviews(reviews).get(GATOR_LOGIN);
  return (
    review?.user?.id === GATOR_BOT_ID &&
    review.state.toUpperCase() === "APPROVED" &&
    review.commit_id === headSha
  );
}

// Returns { pass, message }. `commitPages` is only needed for Gator approvals.
export function decide({
  maintainersMarkdown,
  reviews,
  author,
  headSha,
  commitPages,
}) {
  const maintainers = parseMaintainers(maintainersMarkdown);
  if (maintainers.size === 0) {
    // Fail closed: an unparseable list must never satisfy the gate.
    return {
      pass: false,
      message: "Could not parse any maintainers from MAINTAINERS.md",
    };
  }

  const approved = [...approvers(reviews)].filter((l) => maintainers.has(l));
  if (approved.length > 0) {
    const names = approved.sort().map((l) => `@${l}`);
    return { pass: true, message: `Approved by ${names.join(", ")}` };
  }

  const needs =
    "Needs maintainer approval or current-head Gator approval of a maintainer-authored PR with verified maintainer commits";
  if (
    !maintainers.has(author.toLowerCase()) ||
    !/^[0-9a-f]{40}$/.test(headSha) ||
    !gatorApprovedHead(reviews, headSha)
  ) {
    return { pass: false, message: needs };
  }
  const problem = commitProblem(commitPages ?? [], maintainers, headSha);
  if (problem) return { pass: false, message: `${problem}. ${needs}` };
  return {
    pass: true,
    message:
      "Approved by Gator on the current head of a PR with verified maintainer commits",
  };
}
