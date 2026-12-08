// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo } from "./repo.mjs";

const INDEX = fileURLToPath(new URL("../index.mjs", import.meta.url));

// Under GitHub Actions the parent env carries the real job's INPUT_* and
// GITHUB_* (step summary, outputs); the child must never see them.
function childEnv(vars) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    const upper = key.toUpperCase();
    if (upper.startsWith("INPUT_") || upper.startsWith("GITHUB_")) continue;
    env[key] = value;
  }
  return { ...env, ...vars };
}

function run(cwd, vars) {
  const result = spawnSync(process.execPath, [INDEX], {
    cwd,
    env: childEnv(vars),
    encoding: "utf8",
  });
  const lines = result.stdout.split(/\r?\n/);
  const errors = lines.filter((l) => l.startsWith("::error"));
  return { status: result.status, lines, errors, stderr: result.stderr };
}

test("clean commits pass", () => {
  const { cwd, base } = makeRepo([
    `feat: add a thing\n\nBody text.`,
    `fix: another`,
  ]);
  const { status, errors, lines } = run(cwd, { INPUT_BASE: base });
  assert.deepEqual(errors, []);
  assert.equal(status, 0);
  assert.ok(lines.includes(`Checked 2 commits in ${base}..HEAD, 0 problems`));
});

// The offending commit from ai-openshell/desktop pull request 42.
test("Cursor co-author trailer fails, naming the commit and the text", () => {
  const { cwd, base, commits } = makeRepo([
    `feat: something\n\nCo-authored-by: Cursor <cursoragent@cursor.com>\n`,
  ]);
  const { status, errors } = run(cwd, { INPUT_BASE: base });
  assert.deepEqual(errors, [
    `::error::${commits[0]}: AI-agent attribution (Cursor): Co-authored-by: Cursor <cursoragent@cursor.com>`,
  ]);
  assert.equal(status, 1);
});

test("only offending commits are reported, oldest range excluded", () => {
  const { cwd, base, commits } = makeRepo([
    "feat: ok",
    "feat: bad\n\nCo-Authored-By: Claude <noreply@anthropic.com>",
    "feat: ok again",
  ]);
  const { errors } = run(cwd, { INPUT_BASE: commits[0] });
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes(commits[1]));
  assert.ok(
    !run(cwd, { INPUT_BASE: base, INPUT_HEAD: commits[0] }).errors.length,
  );
});

test("head selects the end of the range", () => {
  const { cwd, base, commits } = makeRepo([
    "feat: ok",
    "feat: bad\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)",
  ]);
  assert.equal(
    run(cwd, { INPUT_BASE: base, INPUT_HEAD: commits[0] }).status,
    0,
  );
  assert.equal(
    run(cwd, { INPUT_BASE: base, INPUT_HEAD: commits[1] }).status,
    1,
  );
});

test("multiple problems in one commit are all listed", () => {
  const { cwd, base } = makeRepo([
    "feat: x\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nCo-Authored-By: Claude <noreply@anthropic.com>",
  ]);
  const { errors } = run(cwd, { INPUT_BASE: base });
  assert.equal(errors.length, 2);
});

test("a commit message in the subject is checked too", () => {
  const { cwd, base } = makeRepo(["Generated with Cursor"]);
  assert.equal(run(cwd, { INPUT_BASE: base }).status, 1);
});

test("a missing base fails clearly", () => {
  const { cwd } = makeRepo([]);
  const { status, errors } = run(cwd, {});
  assert.equal(status, 1);
  assert.deepEqual(errors, ["::error::The base input is required."]);
});

test("an unknown base fails with guidance", () => {
  const { cwd } = makeRepo([]);
  const { status, errors } = run(cwd, { INPUT_BASE: "0".repeat(40) });
  assert.equal(status, 1);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes("fetch-depth: 0"));
});

test("a base that looks like a flag is not passed to git as one", () => {
  const { cwd } = makeRepo([]);
  const { status, errors } = run(cwd, { INPUT_BASE: "--output=pwned" });
  assert.equal(status, 1);
  assert.equal(errors.length, 1);
});

test("commit text can't inject workflow commands", () => {
  const { cwd, base } = makeRepo([
    "feat: x\n\nCo-authored-by: Claude <a@b.c> %0A::error::forged",
  ]);
  const { errors, lines } = run(cwd, { INPUT_BASE: base });
  assert.equal(errors.length, 1);
  assert.ok(!lines.some((l) => l.startsWith("::error::forged")));
});

test("writes a job summary", () => {
  const { cwd, base, commits } = makeRepo([
    "feat: x\n\nCo-authored-by: Cursor <cursoragent@cursor.com>",
  ]);
  const summary = join(cwd, "..", `summary-${Date.now()}.md`);
  writeFileSync(summary, "");
  run(cwd, { INPUT_BASE: base, GITHUB_STEP_SUMMARY: summary });
  const text = readFileSync(summary, "utf8");
  assert.ok(text.includes("### Commit trailers check"));
  assert.ok(text.includes(commits[0].slice(0, 12)));
});
