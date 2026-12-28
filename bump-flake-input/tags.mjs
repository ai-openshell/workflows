// SPDX-License-Identifier: Apache-2.0

const release = /^v(\d+)\.(\d+)\.(\d+)(?:-pre\.([1-9]\d*))?$/;

function version(tag) {
  const [, major, minor, patch, pre] = release.exec(tag);
  // A stable release sorts above every prerelease of the same version.
  return [Number(major), Number(minor), Number(patch), Number(pre ?? Infinity)];
}

function compare(a, b) {
  const left = version(a);
  const right = version(b);
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

export function selectTag(
  tags,
  { requested = "latest", pinned, scheduled = false } = {},
) {
  const matches = tags.filter(
    ({ name }) =>
      release.test(name) && (requested === "latest" || name === requested),
  );
  if (!matches.length)
    throw new Error("No matching release tag for " + requested);

  const target = matches.sort((a, b) => compare(a.name, b.name)).at(-1);
  if (pinned !== undefined) {
    if (!release.test(pinned)) throw new Error("Invalid pinned tag " + pinned);
    const order = compare(target.name, pinned);
    if (order === 0 || (scheduled && order < 0)) return null;
  }
  return { tag: target.name, rev: target.commit.sha };
}

export async function discoverTag(
  input,
  { token, apiUrl = "https://api.github.com", revision, ...options } = {},
) {
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const repo = `${apiUrl}/repos/ai-openshell/${encodeURIComponent(input)}`;
  const tags = [];
  let url = `${repo}/tags?per_page=100`;
  while (url) {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    tags.push(...(await response.json()));
    url = response.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
  }
  const target = selectTag(tags, options);
  if (!target || !options.scheduled || revision === target.rev) return target;

  const response = await fetch(
    `${repo}/compare/${revision}...${target.rev}?per_page=1`,
    { headers },
  );
  if (!response.ok)
    throw new Error(`Commit comparison returned ${response.status}`);
  const { status } = await response.json();
  return status === "ahead" ? target : null;
}
