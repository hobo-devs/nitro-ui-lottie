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
  - `react`: `19.3.0`, exact. `nitro-ui-renderer` 0.2.0 has `react` `19.3.0` as an exact
    `dependency`, not a peer. With any other version in the app, the package manager gives the
    renderer its own nested `react`, and the app gets two copies. `^19` allowed 19.0 to 19.2, and
    `~19.3.0` would still allow 19.3.1.
  - `nitro-ui-renderer`: `^0.2.0`. On 0.x, a caret allows only patch releases (`<0.3.0`).
  - `nitro-core`: exact, `1.0.0-alpha.nightly.137.gd4793c40b8b8`. The published tarball holds the
    Nitrogen bindings that the `nitrogen` of that nightly generated (ADR 0010), and the
    hand-written Swift and Kotlin compile against the generated spec classes and the native API
    of that `nitro-core` (`Callback`, `callSync`, `callOnUI`). Nightlies give no API or ABI
    promise between builds, so we declare only the version that we built and tested.
    `nitro-ui prepare` generates the bindings again with the SDK's own `nitrogen` (when its marker
    in `.nitro/codegen` is missing or out of date), but it does not change the hand-written code.
  - `nitro-ui prepare` does not check a fixed version. It stops when a native module resolves a
    `nitro-core` version that is not equal to the version that the installed `nitro-ui-cli`
    resolves (`generateModules` in `nativeModules.ts`). `nitro-ui-cli`, `nitro-ui-renderer`,
    `nitro-ui-glass` and `nitro-ui-navigation` 0.2.0 all depend on this same nightly, exactly.
  - NitroUI 0.2.1 keeps `react` `19.3.0` and the same `nitro-core` nightly in all of these
    packages, so the peer pins do not change. The example and the root `devDependencies` use
    0.2.1, and the `^0.2.0` peer range accepts it.

## Consequences

- An app gets one copy of each peer. Before, these three packages were exact `dependencies`. An
  app on other versions then got a second copy of each: `nitro-ui prepare` failed on the
  `nitro-core` mismatch, `registerView` wrote to the registry of a second renderer, and two
  copies of React broke hooks.
- Each NitroUI SDK update that changes the `nitro-core` nightly or the `react` version needs a
  new release of this package with the new pins. This also holds for a `nitro-ui-renderer` 0.2.x
  patch: `^0.2.0` accepts it, but when it moves to a new nightly or a new `react`, our exact peers
  no longer match it. The alternative is a looser `nitro-core` range (for example
  `>=1.0.0-alpha.nightly.137 <2.0.0`) that leaves the check to `nitro-ui prepare`. That check
  compares with the installed SDK, so it would pass for any nightly that the SDK uses. We did not
  take it, because the package would then build against a nightly that we never built or tested.
- Package managers that do not install peers by themselves (pnpm with
  `auto-install-peers=false`, Yarn Berry) need the app to add `nitro-core` at the exact version.
  Apps usually depend on `react` and `nitro-ui-renderer` directly already. The README says this
  in its install section.
- One `bun install` makes one store. The package and the app share one copy of `react` and
  `nitro-ui-renderer`.
- Edits in `src/`, `ios/` and `android/` show up in the example without a reinstall.
- Example scripts run from the root: `example:prepare`, `example:ios`, `example:android`. Their
  names do not match npm lifecycle hooks.
