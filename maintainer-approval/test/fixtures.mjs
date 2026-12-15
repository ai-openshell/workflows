// SPDX-License-Identifier: Apache-2.0

import { GATOR_BOT_ID } from "../gate.mjs";

export const TABLE = `# Maintainers

| Name | GitHub ID | Company/Organization |
| --- | --- | --- |
| Derek Carr | [@derekwaynecarr](https://github.com/derekwaynecarr) | Red Hat |
| Evan Lezar | [@elezar](https://github.com/elezar) | NVIDIA |
| Piotr Mlocek | [@pimlock](https://github.com/pimlock) | NVIDIA |
`;
export const HEAD_SHA = "a".repeat(40);

export function review(login, state, id) {
  return { id, user: { login }, state };
}

export function gatorReview({
  state = "APPROVED",
  id = 1,
  commitId = HEAD_SHA,
  botId = GATOR_BOT_ID,
} = {}) {
  return {
    id,
    user: { login: "gator-review-bot[bot]", id: botId, type: "Bot" },
    state,
    commit_id: commitId,
  };
}

export function signedCommit(
  oid = HEAD_SHA,
  { author = "pimlock", committer = "pimlock", signer = 1 } = {},
) {
  return {
    oid,
    author: { user: { login: author } },
    committer: { user: { login: committer, databaseId: 1 } },
    committedViaWeb: false,
    signature: {
      isValid: true,
      signer: { databaseId: signer },
      wasSignedByGitHub: false,
    },
  };
}

export function commitPage(
  commits,
  { count = 1, head = HEAD_SHA, next = null } = {},
) {
  return {
    data: {
      repository: {
        pullRequest: {
          headRefOid: head,
          baseRefOid: "b".repeat(40),
          commits: {
            totalCount: count,
            pageInfo: { hasNextPage: next !== null, endCursor: next },
            nodes: commits.map((commit) => ({ commit })),
          },
        },
      },
    },
  };
}
