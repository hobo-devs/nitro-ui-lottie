# 0008. Source handling

## Status

Accepted. ADR 0015 replaces the per-component serialization with a module-level `WeakMap` per
animation object, so two views with the same object serialize it once. Amended after the code
review: the dotLottie test checks only the URL path, not the whole string.

## Context

v8's `source` type is `string | AnimationObject | { uri: string } | number`. A `number` is a
Metro asset, for example `require('./a.lottie')`. v8's `parsePossibleSources` resolves it with
`Image.resolveAssetSource` and always loads it as dotLottie.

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
| `{ uri }` whose path ends in `.lottie` | `sourceDotLottieURI` |
| other `{ uri }` | `sourceURL` |
| animation object | `sourceJson`, from `JSON.stringify` |

The dotLottie test (`isDotLottieURI`) removes the query and the fragment, then the
`scheme://authority` part when there is one, and checks that the rest ends in `.lottie`, ignoring
case. Scheme-less paths such as `bundled_star.lottie` work. It uses string parsing, not `URL`,
because a scheme-less path is not a valid URL.

v7 and v8 used `uri.includes('.lottie')`. That also matches host names, for example
`https://assets5.lottiefiles.com/packages/x.json`, so a JSON URL went to the dotLottie loader and
failed on iOS. It also matched query values and folder names (`?file=a.lottie`,
`/a.lottie/b.json`). This is a breaking change from v7 and v8: a dotLottie URL whose path does not
end in `.lottie` now loads as JSON.

The result is memoized with `useMemo` on `source`. So each component serializes a given object
once, and again only when the `source` identity changes. This is not a global cache: two views
with the same object each serialize it.

Numeric `require()` assets and `.lottie` imports are not supported. `LottieSource` is
`string | AnimationObject | { uri: string }`, with no `number` member.

## Consequences

- Pass a stable object (a module-level import) to avoid repeated serialization.
- dotLottie files must be hosted remotely, or bundled natively and loaded by name or URL.
- Phase 1: native code loads only `sourceJson` and `sourceName`. `sourceURL` and
  `sourceDotLottieURI` report "URL and dotLottie sources are not implemented yet" through
  `onAnimationFailure`.
