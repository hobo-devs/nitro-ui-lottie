# 0020. Automated releases with release-please

## Status

Accepted. Replaces the release steps of [0011](0011-publishing.md). The rest of 0011 (trusted
publishing, hardening, previews) still applies.

## Context

Under 0011, a maintainer bumped `version` in `package.json` by hand and ran the publish workflow
with `latest`. We want `latest` releases, the version bump and the changelog to follow from the
conventional commits on `main`.

Three limits shape the design:

- The npm trusted publisher is configured for `hobo-devs/nitro-ui-lottie`, workflow file
  `publish.yml`, no environment. The OIDC token must come from that file as the top-level
  workflow, not from a reusable workflow that another file calls.
- Events made with `GITHUB_TOKEN` do not start other workflows (only `workflow_dispatch` and
  `repository_dispatch` are exceptions). A release that release-please creates with
  `GITHUB_TOKEN` does not trigger an `on: release` workflow. A PR that it opens or updates is a
  special case: GitHub creates the `pull_request` runs, but holds them until a user with write
  access approves them
  ([GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)).
- release-please can open PRs only when the repository setting "Allow GitHub Actions to create and
  approve pull requests" is on.

## Decision

Release-please runs in manifest mode inside `.github/workflows/publish.yml`.

- Config: `release-please-config.json`, release type `node`, one package at `.`. Tags are
  `vX.Y.Z` (`include-component-in-tag: false`). `bump-minor-pre-major: true`, so while the version
  is below 1.0.0 a breaking change bumps the minor. A `feat` bumps the minor and a `fix` or `perf`
  bumps the patch. Commits that change only `example/`, `docs/` or `.github/` are left out of the
  changelog (`exclude-paths`).
- Manifest: `.release-please-manifest.json` starts at `0.0.1`, the version that npm has on
  `latest`. The history after it contains `feat` commits, so the first release is `0.1.0`. No
  `release-as` is set, so no cleanup commit is needed after the first release.
- Tag `v0.0.1`: an annotated tag on `bfd302e`, the first commit of this repository. That commit
  adds only the publish workflow. npm received `0.0.1` by hand before it, so the tag marks the
  start of the history at `0.0.1`. Without this tag, the compare link in the first changelog
  (`compare/v0.0.1...v0.1.0`) gives a 404. Release-please now uses the tag as the last release.
  This removes only `bfd302e` from the commits it reads, and that commit is a `ci:` commit that
  changes only `.github/`, so the changelog does not change. Do not delete the tag.
- First changelog: everything since `0.0.1`, which npm received by hand before the first commit
  of this repository. A dry run (release-please 17.6.0, `--dry-run`) gave 12 features, 27 fixes
  and 2 performance entries. They are fixes to code that was never on `latest`, so the list is
  long but true. `package.json` is already `0.1.0`, so the first release PR changes only
  `CHANGELOG.md` and the manifest.
- Workflow (`publish.yml`, still the only workflow that publishes):
  - Job `release-please` runs on pushes to `main` only. It has `contents: write`,
    `issues: write` (labels) and `pull-requests: write`, no `id-token`, and no checkout.
  - Job `publish` needs `release-please`. When `release_created` is `true`, it checks out the
    release tag and publishes on `latest`. Otherwise a push publishes a preview. One push never
    publishes twice.
  - The publish job checks out the tag, not `github.sha`. With `cancel-in-progress: false`, a newer
    push can replace a queued run, and that later run creates the release.
  - The publish job also runs when `release-please` fails or is skipped (`!cancelled()`), so
    previews keep working.
  - The path filter includes the manifest and the config, because the first release PR does not
    change `package.json`.
- Previews: `package.json` now changes only at a release. When its version is already on npm,
  previews use the next patch (`0.1.1-preview.N.gSHA` after `0.1.0`), so they sort above the
  release.
- If the publish job of a release push fails, use "Re-run failed jobs" on that run. The
  `release-please` job succeeded, so it is not run again and its outputs (`release_created`,
  `tag_name`) stay, and the publish job builds the tag again. Do not use "Re-run all jobs": a new
  `release-please` run finds the release already made, sets `release_created` to `false`, and
  publishes a preview.
- The manual run stays. `preview` builds a preview. `latest` publishes the `package.json` version
  and fails if npm already has it. It is the fallback when the run cannot be re-run. It checks out
  `main`, not the tag, so use it only while `main` has no commits after the release.
- No PAT or GitHub App secret is added.

## Consequences

- The repository setting "Allow GitHub Actions to create and approve pull requests" must be on.
  Until then, the `release-please` job fails on each push to `main`. Previews still publish.
- CI on the release PR waits for approval, because `GITHUB_TOKEN` opened it. A maintainer
  clicks "Approve workflows to run" in the merge box of the PR, and CI then runs. For release
  PR #3, the first CI attempt ended as `action_required`. After approval, CI ran and passed.
  Approve again each time release-please updates the PR.
- To skip the approval step, give release-please a GitHub App installation token (for example
  from `actions/create-github-app-token`) through its `token` input. This needs an App and its
  key as secrets. The token is used only in the `release-please` job, never in the job that can
  mint the OIDC token.
- A push that the path filter skips (for example docs only) does not update the release PR. The
  next push that matches the filter updates it with all commits since the last release.
- To release: merge the release PR. To change the next version, add a commit with a
  `Release-As: X.Y.Z` footer.
- Squash merges keep the PR title as the commit. The title must be a conventional commit, or the
  change is missing from the changelog.
