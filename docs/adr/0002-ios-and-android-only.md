# 0002. Support iOS and Android only

## Status

Accepted

## Context

v7 supports iOS, Android, macOS, visionOS, tvOS, Windows and web. v8 already dropped macOS,
visionOS, tvOS and Windows, because Nitro Views exist only for iOS and Android (v8
`ARCHITECTURE.md`, items 4 and 37). v8 still had a web build, `src/LottieView/index.web.tsx`,
based on `@lottiefiles/dotlottie-react`.

NitroUI renders UIKit views on iOS and Android views on Android. It has no web, Windows, macOS,
visionOS or tvOS renderer.

## Decision

Support iOS and Android only. Compared with v8, the only newly dropped target is web.

## Consequences

- There is one Swift and one Kotlin implementation and no web shim.
- `nitro.json` and the spec decorators (`@iOS`, `@Android`) declare only these two platforms.
- `Package.swift` lists `.iOS(.v16), .macOS(.v13)` in `platforms`. This line comes unchanged from
  the NitroUI module template (`nitro-ui-cli/templates/module/Package.swift`) and the renderer
  package. It is not a macOS target for this library: the implementation uses UIKit and nothing
  is built or tested for macOS.
- The web-only props are dropped (ADR 0003).
