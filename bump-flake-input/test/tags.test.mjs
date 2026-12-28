// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverTag, selectTag } from "../tags.mjs";

function tag(name, sha = "abc") {
  return { name, commit: { sha } };
}

test("discovery follows next links and authenticates every page", async (t) => {
  const first =
    "https://api.github.com/repos/ai-openshell/openshell/tags?per_page=100";
  const next = first + "&page=2";
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url, { headers }) => {
    urls.push(url);
    assert.equal(headers.Authorization, "Bearer test-token");
    if (url === first) {
      return Response.json([tag("v1.0.0")], {
        headers: { link: `<${next}>; rel="next", <${next}>; rel="last"` },
      });
    }
    return Response.json([tag("v2.0.0", "def")], {
      headers: { link: `<${first}>; rel="prev"` },
    });
  });
  const result = await discoverTag("openshell", { token: "test-token" });
  assert.deepEqual(urls, [first, next]);
  assert.deepEqual(result, { tag: "v2.0.0", rev: "def" });
});

test("discovery fails if a later page is unavailable", async (t) => {
  const next =
    "https://api.github.com/repos/ai-openshell/openshell/tags?page=2";
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === next) return new Response(null, { status: 403 });
    return Response.json([tag("v1.0.0")], {
      headers: { link: `<${next}>; rel="next"` },
    });
  });
  await assert.rejects(discoverTag("openshell", {}), /403/);
});

test("latest compares release components and prerelease numbers numerically", () => {
  const tags = [
    tag("v1.9.99"),
    tag("v1.10.10-pre.10", "def"),
    tag("v1.10.10-pre.2"),
    tag("v1.10.9"),
    tag("v2.0.0-rc.1"),
    tag("v2.0.0-pre.0"),
  ];
  assert.deepEqual(selectTag(tags), { tag: "v1.10.10-pre.10", rev: "def" });
});

test("a stable tag supersedes a prerelease even on the same commit", () => {
  const tags = [tag("v1.0.0-pre.9"), tag("v1.0.0")];
  const options = { pinned: "v1.0.0-pre.9", scheduled: true };
  assert.deepEqual(selectTag(tags, options), {
    tag: "v1.0.0",
    rev: "abc",
  });
});

test("scheduled discovery skips equal and older versions", () => {
  const tags = [tag("v1.0.0")];
  for (const pinned of ["v1.0.0", "v1.0.1-pre.1"]) {
    assert.equal(selectTag(tags, { pinned, scheduled: true }), null);
  }
});

test("manual discovery can select an older tag but skips the current one", () => {
  const tags = [tag("v1.0.0"), tag("v2.0.0")];
  const pinned = "v2.0.0";
  assert.deepEqual(selectTag(tags, { pinned, requested: "v1.0.0" }), {
    tag: "v1.0.0",
    rev: "abc",
  });
  assert.equal(selectTag(tags, { pinned }), null);
});

test("missing and unsupported tags fail instead of falling back to latest", () => {
  const tags = [tag("v1.0.0"), tag("nightly")];
  for (const requested of ["v3.0.0", "nightly"]) {
    assert.throws(() => selectTag(tags, { requested }), /No matching/);
  }
  assert.throws(() => selectTag([]), /No matching/);
});

test("scheduled updates require a descendant unless the SHA is unchanged", async (t) => {
  const options = { scheduled: true, pinned: "v1.0.0", revision: "abc" };
  let status = "diverged";
  const request = t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/compare/abc...def?per_page=1")) {
      return Response.json({ status });
    }
    return Response.json([tag("v2.0.0", "def")]);
  });
  assert.equal(await discoverTag("openshell", options), null);
  status = "ahead";
  assert.equal((await discoverTag("openshell", options)).rev, "def");
  options.revision = "def";
  assert.equal((await discoverTag("openshell", options)).tag, "v2.0.0");
  assert.equal(request.mock.callCount(), 5);
});
