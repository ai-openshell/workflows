# workflows

Reusable GitHub Actions workflows for the ai-openshell organization.

## Actions

- [`bump-flake-input`](bump-flake-input/): update a release pin and open a signed-off pull request.
- [`spdx-check`](spdx-check/): fails the job if source files lack an
  `SPDX-License-Identifier: Apache-2.0` header.
- [`quay-login`](quay-login/): logs docker, podman or helm in to quay.io as a
  robot account, using the job's GitHub OIDC token instead of a secret.
- [`maintainer-approval`](maintainer-approval/): the
  `OpenShell / Maintainer Approval` check. It passes when a maintainer from
  `MAINTAINERS.md` approves, or when Gator approves the current head of a
  maintainer's pull request.
