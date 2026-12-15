# maintainer-approval

The `OpenShell / Maintainer Approval` check. It passes when either:

- a maintainer listed in `MAINTAINERS.md` has approved the pull request, or
- Gator (`gator-review-bot`) has approved the current head of a pull request
  that a maintainer wrote, and every commit is a signed maintainer commit.

It's a JavaScript action with no dependencies. It reads `MAINTAINERS.md`
through the API from the default branch, never from the pull request, so it
needs no checkout. Gator approves only in repositories whose base branch
requires this check, under exactly this name, from GitHub Actions.

```yaml
name: Maintainer Approval

on:
  merge_group:
    types: [checks_requested]
  # The check runs on reviews, not pushes. After a push, GitHub waits for the
  # required check until a review runs it on the new head.
  pull_request_review:
    types: [submitted, dismissed]

permissions:
  contents: read
  pull-requests: read

concurrency:
  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}-${{ github.event.pull_request.head.sha || github.sha }}
  cancel-in-progress: true

jobs:
  maintainer-approval:
    # The required status check. Renaming it breaks the ruleset and Gator.
    name: OpenShell / Maintainer Approval
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: ai-openshell/workflows/maintainer-approval@<sha>
```

Pin a commit SHA, then require `OpenShell / Maintainer Approval` on the
default branch. Merge groups pass without checking, because the pull
request's run already decided approval. Forks and pull requests that aren't
open also pass.
