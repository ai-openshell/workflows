// SPDX-License-Identifier: Apache-2.0

import { appendFileSync } from "node:fs";
import { listCommits } from "./commits.mjs";
import { findAttribution } from "./rules.mjs";

const ESCAPES = { "%": "%25", "\r": "%0D", "\n": "%0A" };

// Escaped so commit text can't break out of the workflow command.
function error(message) {
  return `::error::${message.replace(/[%\r\n]/g, (char) => ESCAPES[char])}`;
}

function check(commits) {
  const problems = [];
  for (const { sha, message } of commits) {
    for (const { line, agent } of findAttribution(message)) {
      problems.push({ sha, text: `AI-agent attribution (${agent}): ${line}` });
    }
  }
  return problems;
}

function writeSummary(path, result, problems) {
  const rows = problems
    .map(({ sha, text }) => `- \`${sha.slice(0, 12)}\`: ${text}\n`)
    .join("");
  appendFileSync(path, `### Commit trailers check\n\n${result}\n\n${rows}`);
}

function main() {
  const base = process.env.INPUT_BASE?.trim();
  const head = process.env.INPUT_HEAD?.trim() || "HEAD";
  if (!base) {
    console.log(error("The base input is required."));
    process.exitCode = 1;
    return;
  }

  let commits;
  try {
    commits = listCommits({ base, head, cwd: process.cwd() });
  } catch (err) {
    const detail = err.stderr?.toString().trim() || err.message;
    console.log(
      error(
        `Cannot list commits in ${base}..${head}; check out the pull request with fetch-depth: 0. ${detail}`,
      ),
    );
    process.exitCode = 1;
    return;
  }

  const problems = check(commits);
  problems.forEach(({ sha, text }) => console.log(error(`${sha}: ${text}`)));
  const result = `Checked ${commits.length} commits in ${base}..${head}, ${problems.length} problems`;
  console.log(result);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) writeSummary(summary, result, problems);
  if (problems.length > 0) process.exitCode = 1;
}

main();
