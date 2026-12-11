# maintainer-approval

Requires either an active approval from a human listed in `MAINTAINERS.md` or a
current-head approval from `gator-review-bot[bot]` on a maintainer-authored PR
whose commits all have verified maintainer provenance.

Both the decision helper (from this SHA-pinned action) and `MAINTAINERS.md`
(fetched from `maintainers-ref`, never the PR head) come from trusted sources so
a PR cannot edit its own approval gate.

```yaml
name: Maintainer Approval

on:
  merge_group:
    types: [checks_requested]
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
    name: OpenShell / Maintainer Approval
    if: >-
      github.event.repository.fork == false &&
      github.event_name != 'merge_group' &&
      github.event.pull_request.state == 'open'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: ai-openshell/workflows/maintainer-approval@<sha>
```

## Inputs

- `maintainers-file` (optional, default `MAINTAINERS.md`): path to the
  maintainer roster file.
- `maintainers-repo` (optional, default `${{ github.repository }}`): repository
  hosting `maintainers-file` (`owner/repo`).
- `maintainers-ref` (optional, default `main`): trusted branch or ref to read
  `maintainers-file` from. Never set this to the PR head.
- `pr-number` (optional, default `${{ github.event.pull_request.number }}`):
  pull request number to evaluate.
- `event-head-sha` (optional, default
  `${{ github.event.pull_request.head.sha }}`): expected PR head SHA from the
  triggering event.
- `token` (optional, default `${{ github.token }}`): GitHub token with
  `contents: read` and `pull-requests: read`.
