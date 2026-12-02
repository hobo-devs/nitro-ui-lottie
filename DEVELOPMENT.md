# Development

Notes for contributors to `nitro-ui-lottie`. Design decisions are recorded in
[docs/adr](docs/adr/README.md).

## Setup

The repository root is the published package. The example app in `example/` is a bun workspace
of the root, so one install links the package into the app and shares a single copy of `react`
and `nitro-ui-renderer`. Edits to `src/`, `ios/` and `android/` show up in the app without a
reinstall.

```sh
bun install                 # installs the package and the example, then runs nitro-ui prepare
bun run specs               # regenerates nitrogen/generated after a spec change
bun run typecheck           # also typechecks the unit tests in test/
bun run test                # unit tests for the JavaScript wrapper (bun test)
bun run example:prepare     # links native modules into the example after native changes
bun run example:ios --device <UDID>
bun run example:android --device <adb-serial>
```

## Performance tests

The HUD on the example app's Performance tab is measured natively by the app-local
`example/Modules/PerfHud` module. It also shows the library's debug counters
(`getLottieDebugStats()`, debug builds only, [ADR 0018](docs/adr/0018-debug-counters.md)).

[ADR 0019](docs/adr/0019-performance-test-methodology.md) describes the method and keeps the
baseline numbers. Simulator and emulator numbers are not device numbers.

## Releasing

Releases follow the [conventional commits](https://www.conventionalcommits.org/) on `main`.
[release-please](https://github.com/googleapis/release-please) keeps a release PR open with the
next version and the `CHANGELOG.md` entry. While the version is below 1.0.0, `feat` bumps the
minor and `fix` or `perf` bumps the patch.

- Each push to `main` publishes `<version>-preview.<run>.g<sha7>` on the `preview` dist-tag.
- Merging the release PR creates the `vX.Y.Z` tag and GitHub release, and publishes that version
  on `latest`.
- CI on the release PR waits for approval, because release-please opens it with `GITHUB_TOKEN`.
  Click "Approve workflows to run" in the merge box of the PR to start it. Do this again each
  time release-please updates the PR.
- If a release publish fails, use "Re-run failed jobs" on that Publish run (not "Re-run all
  jobs", which publishes a preview instead).
- If an outage drops a CI run, start it with `gh workflow run ci.yml --ref main`.

[ADR 0020](docs/adr/0020-release-please.md) has the release details, including the manual
publish fallback.
