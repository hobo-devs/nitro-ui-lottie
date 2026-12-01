# 0001. Port from lottie-react-native v8

## Status

Accepted

## Context

lottie-react-native has two implementations:

- v7, `packages/core`. It uses React Native codegen and Fabric.
- v8, `packages/nitro`. It already uses Nitro Modules. Its `ARCHITECTURE.md` records many native
  fixes over v7: props applied once per batch, value diffing of filters, one finish event per
  run, deterministic source precedence, and failures reported through `onAnimationFailure`.

NitroUI also uses Nitro (`nitro-core`, `nitrogen`). A Nitro spec and its Swift and Kotlin
implementations are close to what NitroUI needs.

## Decision

Port from v8, not from v7.

- The native spec `src/specs/NativeLottieView.nitro.ts` follows v8's `src/LottieView.nitro.ts`.
- `ios/HybridNativeLottieView.swift` and `android/.../HybridNativeLottieView.kt` follow v8's
  `HybridLottieView` files.
- The public API `LottieViewProps` in `src/types.ts` keeps v8's props, names and defaults where
  NitroUI allows. ADR 0003 lists the props and parts that NitroUI does not allow.

## Consequences

- We get v8's native fixes and its documented reasons without porting v7 again.
- Apps that move from lottie-react-native keep most of their props.
- Some API changes are necessary. `LottieView` is a function component with a `LottieViewRef`
  ref (`play`, `pause`, `resume`, `reset`), not a class instance. It is also a named export.
  Layout and style use NitroUI's `layout` and `style` props.
- The native code is in "Phase 1": JSON and bundled-name sources, `resizeMode`, `loop`,
  `speed`, `autoPlay`, `progress` and the four methods work. The other props are stored but not
  yet applied. See the comments at the top of the two native files.
