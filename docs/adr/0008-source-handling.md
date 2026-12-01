# 0008. Source handling

## Status

Accepted

## Context

v8 accepted an animation object, a `{ uri }` object, a numeric `require()` asset (resolved by
Metro), and `.lottie` imports through Metro's asset system.

The NitroUI bundler inlines `.json` imports as JavaScript objects. It packages only images and
fonts as native assets (the Xcode build makes an asset catalog for image and font imports). It
does not package `.json` or `.lottie` files as assets, and there is no numeric asset ID.

JavaScript runs on the UI thread (ADR 0006), so `JSON.stringify` of a large animation costs UI
time.

## Decision

`parseSource` in `src/LottieView.tsx` maps `LottieSource` to one native source prop:

| `source` | Native prop |
| --- | --- |
| string | `sourceName` (iOS main bundle, Android `assets/`) |
| `{ uri }` that contains `.lottie` | `sourceDotLottieURI` (substring test, kept from v7) |
| other `{ uri }` | `sourceURL` |
| animation object | `sourceJson`, from `JSON.stringify` |

The result is memoized with `useMemo` on `source`. So each component serializes a given object
once, and again only when the `source` identity changes. This is not a global cache: two views
with the same object each serialize it.

Numeric `require()` assets and `.lottie` imports are not supported. `LottieSource` has no
`number` member.

## Consequences

- Pass a stable object (a module-level import) to avoid repeated serialization.
- dotLottie files must be hosted remotely, or bundled natively and loaded by name or URL.
- Phase 1: native code loads only `sourceJson` and `sourceName`. `sourceURL` and
  `sourceDotLottieURI` report "URL and dotLottie sources are not implemented yet" through
  `onAnimationFailure`.
