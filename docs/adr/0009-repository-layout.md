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

## Consequences

- One `bun install` makes one store. The package and the app share one copy of `react` and
  `nitro-ui-renderer`.
- Edits in `src/`, `ios/` and `android/` show up in the example without a reinstall.
- Example scripts run from the root: `example:prepare`, `example:ios`, `example:android`. Their
  names do not match npm lifecycle hooks.
