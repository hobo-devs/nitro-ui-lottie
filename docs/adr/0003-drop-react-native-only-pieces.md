# 0003. Drop React Native-only pieces

## Status

Accepted

## Context

v8 is a React Native library. Some of its files and props exist only to plug into React Native
(autolinking, Fabric, JNI loading, `react-native` types) or into its web build. NitroUI does not
use React Native. It registers views with `registerView` from `nitro-ui-renderer`, links modules
with `nitro-ui prepare`, and gives every view the shared props `layout`, `style`,
`gestureRecognizers` and `isUserInteractionEnabled`.

## Decision

Do not port these v8 parts:

| v8 part | Why it is not needed |
| --- | --- |
| `android/.../LottieNitroPackage.kt` | React Native package for autolinking and view registration. NitroUI links modules itself. |
| `android/src/main/cpp/cpp-adapter.cpp`, `android/CMakeLists.txt` | `JNI_OnLoad` that registers the Fabric component descriptor. NitroUI generates the registration. |
| `src/views/LottieView.ts` (`getHostComponent`) | The Fabric host component. The port uses `registerView('NitroLottieView', ...)` in `src/LottieView.tsx`. |
| `src/LottieView/index.web.tsx` | Web build (ADR 0002). |
| `callback(...)` wrappers in `src/LottieView/index.tsx` | Needed by `react-native-nitro-modules` props. NitroUI setters take plain functions. |
| `LottieNitro.podspec`, `react-native.config.js` | CocoaPods and React Native CLI config. Replaced by `Package.swift` (ADR 0005) and `nitro.json`. |
| `ios/.swiftlint.yml`, `ios/PrivacyInfo.xcprivacy` | Not ported yet. |
| `src/LottieView/utils.ts` | Merged into `parseSource` in `src/LottieView.tsx`. |

Do not port these public props: `containerStyle`, `testID`, `onLayout`, `webStyle`, `hover`,
`direction`, `useNativeLooping` and `onAnimationLoop`. `containerStyle` was a v8 wrapper prop
that put the view in an extra React Native `View`, outside the exported `LottieViewProps` (v8
item 5). `testID` and `onLayout` are React Native view props. The others are web or Windows
props that did nothing on iOS and Android in v7 and v8. A `number` source is also dropped (ADR
0008).

`style` is kept, but it is NitroUI's `style`, not a React Native `StyleProp<ViewStyle>`.

Colors in `colorFilters` go through NitroUI's `processColor`. `PlatformColor` does not exist in
NitroUI. v8 had already stopped supporting it.

## Consequences

- `LottieViewProps` extends NitroUI's `SharedViewProps` (without `children`). Use `layout` for
  size and position.
- Apps that pass the dropped props get a type error.
- Colors are `0xRRGGBBAA` numbers or CSS color strings. v8 used React Native's packed ARGB
  numbers.
- `LottieView` is a function component and a named export as well as the default export. v8 had
  a class component and a default export only.
