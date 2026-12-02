// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { commit, makeRepo, tempDir, writeFiles } from "./repo.mjs";

const INDEX = fileURLToPath(new URL("../index.mjs", import.meta.url));
const HEADER = "# SPDX-License-Identifier: Apache-2.0\n";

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

function annotation(path) {
  return `::error file=${path},line=1::Missing SPDX-License-Identifier: Apache-2.0`;
}

test("all files with headers pass", () => {
  const cwd = makeRepo({ "a.py": `${HEADER}print(1)\n`, "pkg/b.py": HEADER });
  const { status, errors, stderr } = run(cwd, { INPUT_INCLUDE: "*.py" });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("failures are annotated in sorted order", () => {
  const cwd = makeRepo({
    "z.py": "x\n",
    "a.py": "x\n",
    "m/b.py": "x\n",
    "ok.py": HEADER,
  });
  const { status, errors } = run(cwd, { INPUT_INCLUDE: "*.py" });
  assert.deepEqual(errors, [
    annotation("a.py"),
    annotation("m/b.py"),
    annotation("z.py"),
  ]);
  assert.equal(status, 1);
});

// git lists x.json before x.json.d/y.py, but x.json is reported as
// x.json.license, which sorts after x.json.d/y.py.
test("sidecar paths are sorted by their reported name", () => {
  const cwd = makeRepo({
    "x.json": "{}\n",
    "x.json.license": "nothing\n",
    "x.json.d/y.py": "x\n",
  });
  const { errors } = run(cwd, { INPUT_INCLUDE: "*.json *.py" });
  assert.deepEqual(errors, [
    annotation("x.json.d/y.py"),
    annotation("x.json.license"),
  ]);
});

test("sidecar with header makes the file pass", () => {
  const cwd = makeRepo({ "cfg.json": "{}\n", "cfg.json.license": HEADER });
  const { status, errors, stderr } = run(cwd, { INPUT_INCLUDE: "*.json" });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("sidecar without header is annotated by its own path", () => {
  const cwd = makeRepo({ "cfg.json": "{}\n", "cfg.json.license": "nothing\n" });
  const { status, errors } = run(cwd, { INPUT_INCLUDE: "*.json" });
  assert.deepEqual(errors, [annotation("cfg.json.license")]);
  assert.equal(status, 1);
});

test("newline-separated include patterns all apply", () => {
  const cwd = makeRepo({ "a.py": "x\n", "b.sh": "x\n", "c.md": "x\n" });
  const { errors } = run(cwd, { INPUT_INCLUDE: "  *.py\n  *.sh\n" });
  assert.deepEqual(errors, [annotation("a.py"), annotation("b.sh")]);
});

test("exclude patterns are honoured", () => {
  const cwd = makeRepo({
    "a.py": HEADER,
    "third_party/x.py": "x\n",
    "m_pb2.py": "x\n",
  });
  const { status, errors, stderr } = run(cwd, {
    INPUT_INCLUDE: "*.py",
    INPUT_EXCLUDE: "third_party/*\n*_pb2.py\n",
  });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("annotation file property is escaped", () => {
  const cwd = makeRepo({ "a,b%.py": "x\n" });
  const { errors } = run(cwd, { INPUT_INCLUDE: "*.py" });
  assert.deepEqual(errors, [annotation("a%2Cb%25.py")]);
});

// Windows forbids newlines and colons in filenames.
test(
  "a filename cannot inject a workflow command",
  { skip: process.platform === "win32" },
  () => {
    const cwd = makeRepo({ "x\n::add-mask::DUMMY\n.py": "x\n" });
    const { lines, errors } = run(cwd, { INPUT_INCLUDE: "*.py" });
    assert.deepEqual(errors, [
      annotation("x%0A%3A%3Aadd-mask%3A%3ADUMMY%0A.py"),
    ]);
    assert.ok(!lines.some((l) => l.startsWith("::add-mask")), lines.join("\n"));
  },
);

test("a long first line does not hide a header on line 2", () => {
  const cwd = makeRepo({ "a.py": `#${"x".repeat(10000)}\n${HEADER}` });
  const { status, errors, stderr } = run(cwd, { INPUT_INCLUDE: "*.py" });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

// Line 1 is 8155 bytes, so "Apache-2.0" on line 2 ends exactly at byte 8192.
test("a license expression cut at 8 KiB is not accepted", () => {
  const line1 = `#${"x".repeat(8153)}\n`;
  const cwd = makeRepo({
    "a.py": `${line1}# SPDX-License-Identifier: Apache-2.0 OR MIT\n`,
  });
  const { status, errors } = run(cwd, { INPUT_INCLUDE: "*.py" });
  assert.deepEqual(errors, [annotation("a.py")]);
  assert.equal(status, 1);
});

test("step summary is appended with failing paths", () => {
  const cwd = makeRepo({ "a.py": "x\n", "m/b.py": "x\n" });
  const summary = join(tempDir(), "summary.md");
  writeFileSync(summary, "existing\n");
  const { status } = run(cwd, {
    INPUT_INCLUDE: "*.py",
    GITHUB_STEP_SUMMARY: summary,
  });
  const text = readFileSync(summary, "utf8");
  assert.ok(text.startsWith("existing\n"), text);
  assert.ok(text.includes("a.py"), text);
  assert.ok(text.includes("m/b.py"), text);
  assert.equal(status, 1);
});

const COPYRIGHT = "SPDX-FileCopyrightText: Copyright (c) 2025 Example Corp";
const LICENSED = `# ${COPYRIGHT}\n${HEADER}x\n`;

function removed(path, notice = COPYRIGHT) {
  return `::error file=${path},line=1::Removed ${notice}`;
}

// Commits `files` as the base, then applies `changes`; null deletes a file.
function repoWithBase(files, changes) {
  const cwd = makeRepo(files);
  const base = commit(cwd);
  for (const [path, content] of Object.entries(changes)) {
    if (content === null) rmSync(join(cwd, path));
    else writeFiles(cwd, { [path]: content });
  }
  return { cwd, base };
}

test("a kept copyright notice passes", () => {
  const { cwd, base } = repoWithBase(
    { "a.py": LICENSED },
    { "a.py": `${LICENSED}y\n` },
  );
  const { status, errors, stderr } = run(cwd, {
    INPUT_INCLUDE: "*.py",
    INPUT_BASE: base,
  });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("a removed copyright notice is annotated", () => {
  const { cwd, base } = repoWithBase(
    { "a.py": LICENSED },
    { "a.py": `${HEADER}x\n` },
  );
  const { status, errors } = run(cwd, {
    INPUT_INCLUDE: "*.py",
    INPUT_BASE: base,
  });
  assert.deepEqual(errors, [removed("a.py")]);
  assert.equal(status, 1);
});

test("a removed notice passes without a base", () => {
  const { cwd } = repoWithBase(
    { "a.py": LICENSED },
    { "a.py": `${HEADER}x\n` },
  );
  const { status, errors, stderr } = run(cwd, { INPUT_INCLUDE: "*.py" });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("a notice may change comment style", () => {
  const { cwd, base } = repoWithBase(
    { "a.css": `/* ${COPYRIGHT} */\n/* ${HEADER.slice(2, -1)} */\n` },
    { "a.css": `/*\n * ${COPYRIGHT}\n * ${HEADER.slice(2)} */\n` },
  );
  const { status, errors, stderr } = run(cwd, {
    INPUT_INCLUDE: "*.css",
    INPUT_BASE: base,
  });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("a deleted file is not reported", () => {
  const { cwd, base } = repoWithBase(
    { "a.py": LICENSED, "b.py": HEADER },
    { "a.py": null },
  );
  execFileSync("git", ["add", "-A"], { cwd });
  const { status, errors, stderr } = run(cwd, {
    INPUT_INCLUDE: "*.py",
    INPUT_BASE: base,
  });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("a notice removed from a sidecar is annotated on the sidecar", () => {
  const { cwd, base } = repoWithBase(
    { "c.json": "{}\n", "c.json.license": `${COPYRIGHT}\n${HEADER.slice(2)}` },
    { "c.json.license": HEADER.slice(2) },
  );
  const { status, errors } = run(cwd, {
    INPUT_INCLUDE: "*.json",
    INPUT_BASE: base,
  });
  assert.deepEqual(errors, [removed("c.json.license")]);
  assert.equal(status, 1);
});

test("notices below line 10 at the base are not tracked", () => {
  const body = `${HEADER}${"x\n".repeat(10)}# ${COPYRIGHT}\n`;
  const { cwd, base } = repoWithBase({ "a.py": body }, { "a.py": HEADER });
  const { status, errors, stderr } = run(cwd, {
    INPUT_INCLUDE: "*.py",
    INPUT_BASE: base,
  });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("excluded files are not checked for removed notices", () => {
  const { cwd, base } = repoWithBase(
    { "vendor/a.py": LICENSED },
    { "vendor/a.py": "x\n" },
  );
  const { status, errors, stderr } = run(cwd, {
    INPUT_INCLUDE: "*.py",
    INPUT_EXCLUDE: "vendor/*",
    INPUT_BASE: base,
  });
  assert.deepEqual(errors, []);
  assert.equal(status, 0, stderr);
});

test("an unknown base fails the step", () => {
  const cwd = makeRepo({ "a.py": HEADER });
  commit(cwd);
  const { status, errors } = run(cwd, {
    INPUT_INCLUDE: "*.py",
    INPUT_BASE: "0".repeat(40),
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^::error::Cannot read base 0{40}/);
  assert.equal(status, 1);
});

test("summary lists removed notices", () => {
  const { cwd, base } = repoWithBase(
    { "a.py": LICENSED },
    { "a.py": `${HEADER}x\n` },
  );
  const summary = join(tempDir(), "summary.md");
  run(cwd, {
    INPUT_INCLUDE: "*.py",
    INPUT_BASE: base,
    GITHUB_STEP_SUMMARY: summary,
  });
  const text = readFileSync(summary, "utf8");
  assert.ok(text.includes(`\`a.py\`: ${COPYRIGHT}`), text);
});
