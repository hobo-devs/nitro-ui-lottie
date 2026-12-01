# 0004. Module and type names

## Status

Accepted

## Context

The Swift module of lottie-ios is named `Lottie`. If our module had the same name, Swift could
not import both. v8 used `LottieNitro`.

Nitrogen generates Swift, Kotlin and C++ types from the names in the spec. A plain name can
clash with other types in the same scope:

- lottie-android has `com.airbnb.lottie.RenderMode`.
- `nitro-ui-renderer` has an image `ResizeMode`.
- `android.graphics.ColorFilter` exists on Android (the reason v8 used `LottieColorFilter`).

## Decision

- The Nitro module is `NitroLottie`. In `nitro.json`: `apple.moduleName` and `android.cxxLibName`
  are `NitroLottie`, `cxxNamespace` is `["lottie"]`, and `android.namespace` is `["lottie"]`, so
  the Kotlin package is `com.margelo.nitro.lottie`. `Package.swift` uses `NitroLottie` for the
  package, the library and the Swift target.
- Spec types have a `Lottie` prefix: `LottieResizeMode`, `LottieRenderMode`,
  `LottieColorFilter`, `LottieTextFilterIOS` and `LottieTextFilterAndroid`
  (`src/specs/LottieTypes.ts`).
- The public types in `src/types.ts` keep v8's names (`ColorFilter`, `TextFilterIOS`,
  `TextFilterAndroid`), and the public `resizeMode` and `renderMode` props use inline unions.

## Consequences

- The Swift file can `import Lottie` and the generated `NitroLottie` types together.
- The Kotlin file can use lottie-android types without import aliases.
- The prefix exists only in the internal spec. Users do not see it.
