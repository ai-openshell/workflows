// SPDX-License-Identifier: Apache-2.0

export function readPin({ nodes, root }, input) {
  const node = nodes[nodes[root].inputs[input]];
  if (!node?.original?.ref || !node.locked?.rev) {
    throw new Error(`Missing tag or revision for ${input} in flake.lock`);
  }
  return { tag: node.original.ref, rev: node.locked.rev };
}

export function replaceTag(source, input, from, to) {
  // Support both name.url = "..." and name = { url = "..."; ... }.
  const name = RegExp.escape(input);
  const key = String.raw`${name}(?:\.|\s*=\s*\{\s*)url`;
  const url = `github:ai-openshell/${name}/`;
  const declaration = new RegExp(
    String.raw`^([ \t]*${key}\s*=\s*"${url})${RegExp.escape(from)}(?="\s*;)`,
    "gm",
  );
  if (source.match(declaration)?.length !== 1) {
    throw new Error(
      `Expected exactly one ${input} URL pinned to ${from} in flake.nix`,
    );
  }
  return source.replace(declaration, (_, prefix) => prefix + to);
}
