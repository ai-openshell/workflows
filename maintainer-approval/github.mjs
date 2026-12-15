// SPDX-License-Identifier: Apache-2.0

const COMMITS_QUERY = `
query($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      headRefOid
      baseRefOid
      commits(first: 100, after: $endCursor) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          commit {
            oid
            author { user { login } }
            committer { user { login databaseId } }
            committedViaWeb
            signature {
              isValid
              signer { databaseId }
              wasSignedByGitHub
            }
          }
        }
      }
    }
  }
}`;

export class GitHub {
  constructor({ token, apiUrl, graphqlUrl, repo }) {
    Object.assign(this, { token, apiUrl, graphqlUrl, repo });
  }

  async request(url, { accept = "application/vnd.github+json", body } = {}) {
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(
        `${url} returned ${response.status}: ${await response.text()}`,
      );
    }
    return response;
  }

  // A file's contents at `ref`.
  async file(path, ref) {
    const url = `${this.apiUrl}/repos/${this.repo}/contents/${path}?ref=${encodeURIComponent(ref)}`;
    return (
      await this.request(url, { accept: "application/vnd.github.raw" })
    ).text();
  }

  async pull(number) {
    return (
      await this.request(`${this.apiUrl}/repos/${this.repo}/pulls/${number}`)
    ).json();
  }

  // Every review, following the Link header across pages.
  async reviews(number) {
    const reviews = [];
    let url = `${this.apiUrl}/repos/${this.repo}/pulls/${number}/reviews?per_page=100`;
    while (url) {
      const response = await this.request(url);
      reviews.push(...(await response.json()));
      url = response.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    }
    return reviews;
  }

  // Every page of the PR's commits, as raw GraphQL responses. The caller
  // checks them for errors and for a consistent, complete list.
  async commitPages(number) {
    const [owner, repo] = this.repo.split("/");
    const pages = [];
    let endCursor = null;
    for (;;) {
      const variables = { owner, repo, number, endCursor };
      const page = await (
        await this.request(this.graphqlUrl, {
          body: { query: COMMITS_QUERY, variables },
        })
      ).json();
      pages.push(page);
      const info = page.data?.repository?.pullRequest?.commits?.pageInfo;
      if (page.errors || !info?.hasNextPage) return pages;
      endCursor = info.endCursor;
    }
  }
}
