# 0011. Publishing

## Status

Accepted

## Context

We want frequent preview builds and controlled stable releases, with no npm token stored in the
repository. The publish job can mint an OIDC token, so it must not run unreviewed third-party
code.

## Decision

`.github/workflows/publish.yml` publishes with npm trusted publishing (OIDC) from
`hobo-devs/nitro-ui-lottie`. npm adds provenance.

- A push to `main` publishes `<version>-preview.<run number>.<short sha>` on the `preview`
  dist-tag. It runs only when the push changes `src/**`, `ios/**`, `android/**`,
  `Package.swift`, `nitro.json`, `package.json` or the workflow file.
- A manual run (`workflow_dispatch`) publishes on `preview` (same version scheme) or on `latest`.
  `latest` uses the version in `package.json` and fails if that version is already on npm.
- Every action is pinned by commit SHA. The npm cache is off in this job.
- npm 11.19.1 is installed, because trusted publishing needs npm 11.5.1 or later.
- `.github/workflows/ci.yml` runs on pull requests and pushes to `main` with read-only
  permissions and no OIDC token. It checks codegen, both typechecks, the package file list and
  the workflows (actionlint). It caches only the bun binary, because a cold install is fast.
- The version in `package.json` starts at `0.1.0`. npm already has `0.0.1` (and `0.0.0-stage`).
  The maintainers state that `0.0.1` was published by hand. Previews such as
  `0.1.0-preview.N.sha` sort above `0.0.1`, which a `0.0.1-preview` build would not.

## Consequences

- The trusted publisher must be set up on npmjs.com for this repository and workflow. This is not
  visible in the repository.
- To release, bump `version` in `package.json`, merge, then run the workflow with `latest`.
- Pinned actions must be updated by hand (SHA and version comment).
- At the time of writing, both `latest` and `preview` on npm point to `0.0.1`. The first preview
  run moves `preview`.
