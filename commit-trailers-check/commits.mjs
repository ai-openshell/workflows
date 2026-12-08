// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";

const FIELD = "\x1f";

// Lists the commits in base..head, newest first, with their full messages.
export function listCommits({ base, head, cwd }) {
  const format = ["%H", "%B"].join(FIELD);
  // `--end-of-options` stops a revision that starts with "-" from being
  // read as a flag.
  const stdout = execFileSync(
    "git",
    ["log", "-z", `--format=${format}`, "--end-of-options", `${base}..${head}`],
    {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  return stdout
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const [sha, ...rest] = record.split(FIELD);
      return {
        sha,
        message: rest.join(FIELD),
      };
    });
}
