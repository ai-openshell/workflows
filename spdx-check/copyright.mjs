// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";

const MARKER = "SPDX-FileCopyrightText:";
const LINES = 10;

// Drops comment syntax so a notice can move between comment styles.
function notice(line) {
  const text = line.slice(line.indexOf(MARKER)).trim();
  return text.replace(/(?:-->|\*\/)$/, "").trimEnd();
}

export function headerNotices(buf) {
  return buf
    .toString("latin1")
    .split("\n", LINES)
    .filter((line) => line.includes(MARKER))
    .map(notice);
}

// Maps each source to the notices in its first 10 lines at base.
function baseNotices(base, sources, cwd) {
  const args = ["grep", "-I", "-n", "-z", "-F", "-e", MARKER];
  let stdout;
  try {
    stdout = execFileSync("git", [...args, "--end-of-options", base, "--"], {
      cwd,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    if (err.status === 1) return new Map();
    const reason = err.stderr?.toString().trim() || err.message;
    throw new Error(
      `Cannot read base ${base} (${reason}). Fetch it, for example with fetch-depth: 0.`,
    );
  }

  const wanted = new Set(sources);
  const prefix = `${base}:`;
  const found = new Map();
  for (const record of stdout.toString("latin1").split("\n")) {
    if (!record) continue;
    const [location, lineno, line] = record.split("\0");
    const src = location.slice(prefix.length);
    if (Number(lineno) > LINES || !wanted.has(src)) continue;
    found.set(src, [...(found.get(src) ?? []), notice(line)]);
  }
  return found;
}

// Lists notices in a source's header at base that its header now lacks.
export function findRemoved(base, sources, cwd, readHeader) {
  const removed = [];
  for (const [src, notices] of baseNotices(base, sources, cwd)) {
    const kept = new Set(headerNotices(readHeader(src)));
    for (const text of notices) {
      if (!kept.has(text)) removed.push({ src, notice: text });
    }
  }
  return removed.sort((a, b) => (a.src < b.src ? -1 : a.src > b.src ? 1 : 0));
}
