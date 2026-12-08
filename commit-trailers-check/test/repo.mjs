// SPDX-License-Identifier: Apache-2.0

import { after } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const IDENTITY = ["-c", "user.name=t", "-c", "user.email=t@example.com"];

function git(cwd, args) {
  return execFileSync("git", [...IDENTITY, ...args], {
    cwd,
    encoding: "utf8",
  }).trim();
}

// Commits a change with `message` and returns the commit id.
function commitWith(cwd, message) {
  writeFileSync(join(cwd, "f.txt"), `${Math.random()}\n`);
  git(cwd, ["add", "-A"]);
  execFileSync("git", [...IDENTITY, "commit", "-q", "-F", "-"], {
    cwd,
    input: message,
  });
  return git(cwd, ["rev-parse", "HEAD"]);
}

// Makes a repo whose first commit is `base`, then commits each message in
// `messages` on top of it. Returns the repo, the base id and the commit ids.
export function makeRepo(messages) {
  const cwd = mkdtempSync(join(tmpdir(), "trailers-"));
  dirs.push(cwd);
  git(cwd, ["init", "-q", "-b", "main"]);
  const base = commitWith(cwd, "chore: base");
  const commits = messages.map((message) => commitWith(cwd, message));
  return { cwd, base, commits };
}
