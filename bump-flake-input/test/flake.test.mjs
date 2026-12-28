// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { readPin, replaceTag } from "../flake.mjs";

const url = "github:ai-openshell/openshell/v1.0.0-pre.1";
const line = `    openshell.url = "${url}";`;
const pin = { tag: "v1.0.0-pre.1", rev: "abc" };

test("only the named input changes, preserving comments and aliases", () => {
  const other = `# ${line}\n    alias.url = "${url}";\n`;
  const source = other + line + " # pinned\n";
  assert.equal(
    replaceTag(source, "openshell", pin.tag, "v1.0.0"),
    other +
      '    openshell.url = "github:ai-openshell/openshell/v1.0.0"; # pinned\n',
  );
});

test("an input block keeps its follows declarations", () => {
  const source = `    desktop = {
      url = "github:ai-openshell/desktop/v1.0.0";
      inputs.treefmt-nix.follows = "treefmt-nix";
    };`;
  assert.equal(
    replaceTag(source, "desktop", "v1.0.0", "v1.1.0-pre.1"),
    source.replace("v1.0.0", "v1.1.0-pre.1"),
  );
});

test("rejects missing, stale and duplicate input declarations", () => {
  for (const source of [
    "",
    line.replace(pin.tag, "main"),
    line + "\n" + line,
  ]) {
    assert.throws(
      () => replaceTag(source, "openshell", pin.tag, "v1.0.0"),
      /exactly one/,
    );
  }
});

test("reads the tag and revision through the root input", () => {
  const lock = {
    root: "root",
    nodes: {
      root: { inputs: { openshell: "openshell_2" } },
      openshell_2: { original: { ref: pin.tag }, locked: { rev: pin.rev } },
    },
  };
  assert.deepEqual(readPin(lock, "openshell"), pin);
  assert.throws(() => readPin(lock, "missing"), /Missing tag or revision/);
});
