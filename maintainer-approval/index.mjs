// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { decide, gatorApprovedHead } from "./gate.mjs";
import { GitHub } from "./github.mjs";

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  if (process.env.GITHUB_EVENT_NAME === "merge_group") {
    console.log("Approval was checked on the pull request");
    return;
  }
  const pr = event.pull_request;
  if (!pr) throw new Error("Run this on pull_request_review or merge_group");
  if (event.repository.fork || pr.state !== "open") {
    console.log("Skipped: a fork, or a pull request that isn't open");
    return;
  }

  const github = new GitHub({
    token: process.env.INPUT_TOKEN,
    apiUrl: process.env.GITHUB_API_URL,
    graphqlUrl: process.env.GITHUB_GRAPHQL_URL,
    repo: process.env.GITHUB_REPOSITORY,
  });
  // Read the list from the default branch, never the pull request head, or a
  // contributor could add themselves and self-approve.
  const maintainersMarkdown = await github.file(
    "MAINTAINERS.md",
    event.repository.default_branch,
  );
  const reviews = await github.reviews(pr.number);
  const live = await github.pull(pr.number);
  if (live.head.sha !== pr.head.sha) {
    throw new Error("PR head changed while checking approval");
  }

  let commitPages = [];
  if (gatorApprovedHead(reviews, live.head.sha)) {
    try {
      commitPages = await github.commitPages(pr.number);
    } catch (error) {
      console.log(
        `Could not verify PR commits for Gator approval: ${error.message}`,
      );
    }
  }

  const { pass, message } = decide({
    maintainersMarkdown,
    reviews,
    author: live.user.login,
    headSha: live.head.sha,
    commitPages,
  });
  if (pass) {
    console.log(message);
  } else {
    console.log(`::error::${message}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.log(`::error::${error.message}`);
  process.exitCode = 1;
});
