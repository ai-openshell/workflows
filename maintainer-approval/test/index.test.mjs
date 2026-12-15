// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  commitPage,
  gatorReview,
  HEAD_SHA,
  review,
  signedCommit,
  TABLE,
} from "./fixtures.mjs";

const INDEX = fileURLToPath(new URL("../index.mjs", import.meta.url));
const REPO = "ai-openshell/desktop";

// A stub GitHub API. `makeRoutes(url)` returns a map from "METHOD path?query"
// to a handler that returns { body, headers }; GraphQL handlers get the
// parsed request body.
async function serve(makeRoutes) {
  const requests = [];
  let routes = {};
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const key = `${req.method} ${req.url}`;
    requests.push(key);
    const handler = routes[key];
    if (!handler) {
      res.writeHead(404).end("not stubbed");
      return;
    }
    const { body, headers = {} } = handler(raw && JSON.parse(raw));
    res.writeHead(200, headers);
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  routes = makeRoutes(url);
  return { url, requests, close: () => server.close() };
}

// Under GitHub Actions the parent env carries the real job's INPUT_* and
// GITHUB_*; the child must never see them.
async function run(api, event, eventName = "pull_request_review") {
  const dir = mkdtempSync(join(tmpdir(), "approval-"));
  const eventPath = join(dir, "event.json");
  writeFileSync(eventPath, JSON.stringify(event));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(INPUT|GITHUB)_/i.test(key),
    ),
  );
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [INDEX], {
      env: {
        ...env,
        INPUT_TOKEN: "token",
        GITHUB_API_URL: api.url,
        GITHUB_GRAPHQL_URL: `${api.url}/graphql`,
        GITHUB_REPOSITORY: REPO,
        GITHUB_EVENT_NAME: eventName,
        GITHUB_EVENT_PATH: eventPath,
      },
    });
    return { status: 0, stdout };
  } catch (error) {
    return { status: error.code, stdout: error.stdout };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function prEvent(headSha = HEAD_SHA) {
  return {
    repository: { fork: false, default_branch: "trunk" },
    pull_request: { number: 42, state: "open", head: { sha: headSha } },
  };
}

// Reviews arrive on two pages; the commits on two GraphQL pages.
const routes = (reviews) => (url) => {
  const pulls = `/repos/${REPO}/pulls/42`;
  return {
    [`GET /repos/${REPO}/contents/MAINTAINERS.md?ref=trunk`]: () => ({
      body: TABLE,
    }),
    [`GET ${pulls}`]: () => ({
      body: { user: { login: "pimlock" }, head: { sha: HEAD_SHA } },
    }),
    [`GET ${pulls}/reviews?per_page=100`]: () => ({
      body: reviews.slice(0, 1),
      headers: {
        link: `<${url}${pulls}/reviews?per_page=100&page=2>; rel="next"`,
      },
    }),
    [`GET ${pulls}/reviews?per_page=100&page=2`]: () => ({
      body: reviews.slice(1),
    }),
    "POST /graphql": ({ variables }) => ({
      body: variables.endCursor
        ? commitPage([signedCommit()], { count: 2 })
        : commitPage([signedCommit("c".repeat(40))], { count: 2, next: "p2" }),
    }),
  };
};

async function withApi(reviews, fn) {
  const api = await serve(routes(reviews));
  try {
    return await fn(api);
  } finally {
    api.close();
  }
}

test("a maintainer approval on a later page passes", async () => {
  await withApi(
    [review("outsider", "APPROVED", 1), review("elezar", "APPROVED", 2)],
    async (api) => {
      const { status, stdout } = await run(api, prEvent());
      assert.equal(status, 0, stdout);
      assert.match(stdout, /Approved by @elezar/);
      assert.ok(!api.requests.includes("POST /graphql"));
    },
  );
});

test("Gator approval passes after reading every commit page", async () => {
  await withApi(
    [review("outsider", "COMMENTED", 1), gatorReview({ id: 2 })],
    async (api) => {
      const { status, stdout } = await run(api, prEvent());
      assert.equal(status, 0, stdout);
      assert.match(stdout, /Approved by Gator/);
      assert.equal(api.requests.filter((r) => r === "POST /graphql").length, 2);
    },
  );
});

test("fails when the head moved since the event", async () => {
  await withApi([review("elezar", "APPROVED", 1)], async (api) => {
    const { status, stdout } = await run(api, prEvent("b".repeat(40)));
    assert.equal(status, 1);
    assert.match(stdout, /::error::PR head changed/);
  });
});

test("fails without an approval", async () => {
  await withApi([review("outsider", "APPROVED", 1)], async (api) => {
    const { status, stdout } = await run(api, prEvent());
    assert.equal(status, 1);
    assert.match(stdout, /::error::Needs maintainer approval/);
  });
});

test("merge groups pass without calling the API", async () => {
  await withApi([], async (api) => {
    const { status } = await run(api, { repository: {} }, "merge_group");
    assert.equal(status, 0);
    assert.deepEqual(api.requests, []);
  });
});
