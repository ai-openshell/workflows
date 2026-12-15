// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { approvers, decide, parseMaintainers, WEB_FLOW_ID } from "../gate.mjs";
import {
  commitPage,
  gatorReview,
  HEAD_SHA,
  review,
  signedCommit,
  TABLE,
} from "./fixtures.mjs";

function pass(reviews, { author = "PiMlOcK", pages, table = TABLE } = {}) {
  return decide({
    maintainersMarkdown: table,
    reviews,
    author,
    headSha: HEAD_SHA,
    commitPages: pages,
  }).pass;
}

const ok = [commitPage([signedCommit()])];

test("parses linked logins only", () => {
  assert.deepEqual(
    parseMaintainers(TABLE),
    new Set(["derekwaynecarr", "elezar", "pimlock"]),
  );
  // A prose mention must not silently grant approval rights.
  const prose = `${TABLE}\nThanks to [@drive-by](mailto:nobody@example.com) too.\n`;
  assert.ok(!parseMaintainers(prose).has("drive-by"));
});

test("the latest decisive review is each reviewer's position", () => {
  const approve = review("elezar", "APPROVED", 1);
  assert.deepEqual(
    approvers([approve, review("elezar", "COMMENTED", 2)]),
    new Set(["elezar"]),
  );
  assert.deepEqual(
    approvers([approve, review("elezar", "DISMISSED", 2)]),
    new Set(),
  );
  assert.deepEqual(
    approvers([approve, review("elezar", "CHANGES_REQUESTED", 2)]),
    new Set(),
  );
  // Ordering comes from the review id, not the order the pages arrived in.
  assert.deepEqual(
    approvers([review("elezar", "DISMISSED", 2), approve]),
    new Set(),
  );
});

test("a maintainer approval passes, case-insensitively", () => {
  assert.ok(pass([review("pimlock", "APPROVED")]));
  assert.ok(pass([review("PiMlOcK", "APPROVED")]));
});

test("no approval, an outsider's, or an unparseable list fails", () => {
  assert.ok(!pass([]));
  assert.ok(!pass([review("outsider", "APPROVED")]));
  assert.ok(
    !pass([review("pimlock", "APPROVED")], { table: "# Maintainers\n" }),
  );
});

test("Gator approval of a maintainer's current head passes", () => {
  // The two commits are on separate pages and come from different maintainers.
  const web = signedCommit("c".repeat(40), {
    author: "elezar",
    signer: WEB_FLOW_ID,
  });
  web.committer = { user: null };
  web.committedViaWeb = true;
  web.signature.wasSignedByGitHub = true;
  const pages = [
    commitPage([web], { count: 2 }),
    commitPage([signedCommit()], { count: 2 }),
  ];
  assert.ok(pass([gatorReview()], { pages }));
});

test("Gator approval doesn't count for a contributor", () => {
  assert.ok(!pass([gatorReview()], { author: "outsider", pages: ok }));
  assert.ok(
    pass([gatorReview(), review("pimlock", "APPROVED")], {
      author: "outsider",
      pages: ok,
    }),
  );
});

test("Gator approval needs the current head and Gator's own ID", () => {
  for (const options of [
    { commitId: "b".repeat(40) },
    { commitId: null },
    { botId: 123 },
  ]) {
    assert.ok(
      !pass([gatorReview(options)], { pages: ok }),
      JSON.stringify(options),
    );
  }
});

test("a later decisive Gator review supersedes its approval; a comment doesn't", () => {
  for (const state of ["DISMISSED", "CHANGES_REQUESTED"]) {
    assert.ok(
      !pass([gatorReview({ state, id: 2 }), gatorReview()], { pages: ok }),
    );
  }
  assert.ok(
    pass([gatorReview(), gatorReview({ state: "COMMENTED", id: 2 })], {
      pages: ok,
    }),
  );
});

test("Gator approval rejects unverified or non-maintainer commits", () => {
  const commits = [
    signedCommit(HEAD_SHA, { author: "outsider" }),
    signedCommit(HEAD_SHA, { committer: "outsider" }),
    signedCommit(HEAD_SHA, { signer: 2 }),
    { ...signedCommit(), author: { user: null } },
    { ...signedCommit(), signature: null },
    {
      ...signedCommit(),
      signature: { isValid: false, signer: { databaseId: 1 } },
    },
    signedCommit(HEAD_SHA, { committer: "web-flow", signer: WEB_FLOW_ID }),
  ];
  for (const commit of commits) {
    assert.ok(
      !pass([gatorReview()], { pages: [commitPage([commit])] }),
      JSON.stringify(commit),
    );
  }
});

test("Gator approval needs the complete commit history", () => {
  const cases = [
    undefined,
    [],
    [commitPage([signedCommit()], { count: 2 })],
    [commitPage([signedCommit()], { head: "c".repeat(40) })],
    [commitPage([signedCommit("c".repeat(40))])],
    [commitPage([signedCommit(), signedCommit()], { count: 2 })],
    [{ errors: [{ message: "boom" }] }],
  ];
  for (const pages of cases) {
    assert.ok(!pass([gatorReview()], { pages }), JSON.stringify(pages));
    assert.ok(pass([review("elezar", "APPROVED")], { pages }));
  }
});
