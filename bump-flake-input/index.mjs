// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { readPin, replaceTag } from "./flake.mjs";
import { discoverTag } from "./tags.mjs";

const { FLAKE_INPUT: input, GITHUB_OUTPUT } = process.env;
const pin = readPin(JSON.parse(readFileSync("flake.lock", "utf8")), input);
const target = await discoverTag(input, {
  apiUrl: process.env.GITHUB_API_URL,
  token: process.env.GH_TOKEN,
  requested: process.env.REQUESTED_TAG || "latest",
  scheduled: process.env.GITHUB_EVENT_NAME === "schedule",
  pinned: pin.tag,
  revision: pin.rev,
});

const { tag, rev } = target ?? pin;

if (target) {
  console.log(`${input}: ${pin.tag} -> ${tag} (${rev})`);
  const source = readFileSync("flake.nix", "utf8");
  writeFileSync("flake.nix", replaceTag(source, input, pin.tag, tag));
  execFileSync("nix", ["flake", "update", input], { stdio: "inherit" });
  execFileSync("nix", ["run", ".#update"], { stdio: "inherit" });
} else {
  console.log(`No update from ${pin.tag}`);
}

appendFileSync(
  GITHUB_OUTPUT,
  `tag=${tag}\nrev=${rev}\nchanged=${Boolean(target)}\n`,
);
