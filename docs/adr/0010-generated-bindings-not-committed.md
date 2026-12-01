# 0010. Generated Nitro bindings are not committed

## Status

Accepted

## Context

v8 committed `nitrogen/generated/`, because its podspec, `build.gradle` and CMake files needed
the generated files before any build step could run.

In NitroUI, `nitro-ui prepare` runs Nitrogen for each linked module when the generated files
are missing or the specs, `nitro.json` or `package.json` change (`generateModules` in
`nitro-ui-cli`). So the files do not need to be in git. The package still refers to them:
`Package.swift` compiles `nitrogen/generated/...`, and `package.json` maps `#nitro/*` to
`nitrogen/generated/shared/javascript/*.cjs`.

## Decision

- `.gitignore` ignores `/nitrogen/generated/`.
- `bun run specs` (Nitrogen) regenerates the files.
- The publish workflow runs `bun run specs` and then `bun run typecheck` before it packs and
  publishes.
- The `files` allowlist in `package.json` includes `nitrogen/generated`, so the published tarball
  contains the bindings and is complete before an app runs `nitro-ui prepare`.

## Consequences

- Spec changes do not produce large generated diffs in reviews.
- After a fresh clone or a spec change, run `bun run specs` before `bun run typecheck`.
- The published bindings come from the pinned `nitrogen` version in `devDependencies`. CI does
  not compare them with a committed copy.
