# 0009. Repository layout

## Status

Accepted

## Context

The first commits used a monorepo: the package in `packages/nitro-ui-lottie/`, and the example
app as the install root with a private root manifest (commits `09d8007`, `6f22e07`). The
repository holds only one package and its example, so the extra level gave no value.

An example-rooted workspace that pointed at `..` was also tried. The root and the example then
each installed into the root `node_modules`. A root install that ran first gave the package its
own `react`, and a later example install did not relink it. The bundle then held two copies of
`react` (commit `9b519a1`).

## Decision

- The repository root is the published package `nitro-ui-lottie`.
- `example/` is a NitroUI app that uses the package.
- The root `package.json` is the only workspace root, with
  `"workspaces": ["example", "example/Modules/*"]`. `example/Modules/*` is where the NitroUI CLI
  finds local modules. The folder does not exist yet.
- `example/` stays out of the package: `nitro.json` `ignorePaths`, `tsconfig.json` `exclude`,
  and the `files` allowlist all leave it out.
- `react`, `nitro-ui-renderer` and `nitro-core` are `peerDependencies`. The app supplies them.
  The same exact versions are also in `devDependencies`, for local work and CI.
  - `react`: `^19`.
  - `nitro-ui-renderer`: `^0.2.0`. On 0.x, a caret allows only patch releases (`<0.3.0`).
  - `nitro-core`: the exact version that `nitro-ui-cli` 0.2.0 pins
    (`1.0.0-alpha.nightly.137.gd4793c40b8b8`). `nitro-ui prepare` stops when a native module
    resolves a `nitro-core` version that is not equal to the SDK's version, so a range gives no
    value. `nitro-ui-renderer`, `nitro-ui-glass` and `nitro-ui-navigation` pin this same version.

## Consequences

- An app gets one copy of each peer. Before, these three packages were exact `dependencies`. An
  app on other versions then got a second copy of each: `nitro-ui prepare` failed on the
  `nitro-core` mismatch, `registerView` wrote to the registry of a second renderer, and two
  copies of React broke hooks.
- Each NitroUI SDK update that changes the `nitro-core` nightly needs a new release of this
  package with the new pin. The alternative is a looser range (for example
  `>=1.0.0-alpha.nightly.137 <2.0.0`) that leaves the check to `nitro-ui prepare`. We did not
  take it, because the package manager would then accept versions that the CLI rejects.
- One `bun install` makes one store. The package and the app share one copy of `react` and
  `nitro-ui-renderer`.
- Edits in `src/`, `ios/` and `android/` show up in the example without a reinstall.
- Example scripts run from the root: `example:prepare`, `example:ios`, `example:android`. Their
  names do not match npm lifecycle hooks.
