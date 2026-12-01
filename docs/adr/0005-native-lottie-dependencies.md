# 0005. Native Lottie dependencies

## Status

Accepted

## Context

NitroUI builds iOS modules only with Swift Package Manager. `nitro-ui prepare` wraps each
module's `Package.swift` and resolves it next to `nitro-core` and `nitro-ui-renderer`. It does
not run CocoaPods.

v7 and v8 pin lottie-ios 4.6.0 (podspec) and lottie-android 6.7.1 (`build.gradle`).

## Decision

- iOS: `Package.swift` depends on `https://github.com/airbnb/lottie-spm.git` with
  `exact: "4.6.0"`, and the `NitroLottie` target uses its `Lottie` product. There is no podspec.
- Android: `android/build.gradle` declares
  `implementation("com.airbnb.android:lottie:6.7.1")`. NitroUI applies this file to its runtime
  library, where the module's Kotlin sources compile.
- Both versions match v7 and v8, so a rendering difference comes from our code, not from a
  different Lottie version.

## Consequences

- No CocoaPods setup is needed in NitroUI apps.
- To update Lottie, change both pins together and test both platforms.
- `lottie-spm` is the SPM distribution of lottie-ios, so the iOS version follows lottie-spm tags.
