# Bump flake input

Run this composite action on a clean checkout of trusted `main` with Node 24,
Nix, Git and the GitHub CLI on `PATH`. Serialize runs in the caller. The
input must pin `github:ai-openshell/<input>/<tag>` in `flake.nix`.

```yaml
- uses: actions/checkout@v7
  with:
    persist-credentials: false
- uses: actions/create-github-app-token@v3
  id: app
  with:
    client-id: ${{ vars.APP_CLIENT_ID }}
    permission-contents: write
    permission-pull-requests: write
- uses: ai-openshell/workflows/bump-flake-input@<commit>
  id: bump
  with:
    input: openshell
    tag: ${{ inputs.tag || 'latest' }}
    app-slug: ${{ steps.app.outputs.app-slug }}
    token: ${{ steps.app.outputs.token }}
```

The example requires an App configured for OIDC and `id-token: write`.
Tag discovery uses the caller's GitHub token. The default `latest` selects
the highest `vX.Y.Z` or `vX.Y.Z-pre.N` tag. Scheduled updates require a
higher version on the same commit or a descendant. Manual runs can select
an older version.

The action edits the input URL, runs `nix flake update <input>` and then
`nix run .#update`. Put any required pre-publication checks in the
repository's `update` command. A failed command stops publication.

[Create Pull Request](https://github.com/peter-evans/create-pull-request)
commits all checkout changes, including new non-ignored files, with the
App bot's sign-off. It opens a PR from `<input>-pin/<tag>` against `main`.
An open PR skips publication. Scheduled runs also skip closed proposals.

Use the `pr` output for notifications. It contains a URL only when a new
PR opens. `changed` indicates whether the local update ran. The action also
returns the selected `tag` and `rev`. An unchanged pin skips both Nix
commands and publication.
