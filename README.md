# nitro-ui-lottie

Lottie animations for [NitroUI](https://nitro-ui.com), rendered by
[lottie-ios](https://github.com/airbnb/lottie-ios) 4.6.0 and
[lottie-android](https://github.com/airbnb/lottie-android) 6.7.1. It is a port of
[lottie-react-native](https://github.com/lottie-react-native/lottie-react-native) v8 and keeps
its public props.

> Work in progress. All sources and props are implemented on iOS and Android.

## Install

```sh
bun add nitro-ui-lottie
bun run nitro-ui prepare
```

The NitroUI CLI finds the module through the app's dependencies. Rebuild the native app after
installing.

`react` (`19.3.0`), `nitro-ui-renderer` (`^0.2.0`) and `nitro-core`
(`1.0.0-alpha.nightly.137.gd4793c40b8b8`) are peer dependencies, at the versions that NitroUI 0.2.0
and 0.2.1 use. bun, npm and pnpm (by default) install them for you. With a package manager that
does not install peers (pnpm with `auto-install-peers=false`, Yarn Berry), add `nitro-core` to the
app yourself, at that exact version:

```sh
pnpm add nitro-core@1.0.0-alpha.nightly.137.gd4793c40b8b8
```

## Usage

```tsx
import { useRef } from 'react'
import { LottieView, type LottieViewRef } from 'nitro-ui-lottie'
import animation from './animations/LottieLogo1.json'

export function Logo() {
  const lottie = useRef<LottieViewRef>(null)
  return (
    <LottieView
      ref={lottie}
      source={animation}
      autoPlay
      loop
      layout={{ width: 200, height: 200 }}
      onAnimationFinish={(isCancelled) => console.log('finished', isCancelled)}
    />
  )
}
```

Give the view an explicit size with `layout`. The view has no intrinsic size yet.

## Callbacks

Callbacks run synchronously on the main thread when the event happens, also from inside a ref
method. `play()`, `pause()` and `reset()` call `onAnimationFinish(true)` for the run they interrupt
before they return. So a handler that calls `play()` when `isCancelled` is `true` recurses without
end: `play()` interrupts the run, which calls the handler, which calls `play()` again. Start a new
run only from `onAnimationFinish(false)`, or check a flag of your own first.

## Sources

| `source`                       | Loaded as                                                       |
| ------------------------------ | --------------------------------------------------------------- |
| animation object (JSON import) | the serialized JSON                                             |
| `{ uri: 'https://…/a.json' }`  | a remote or file URL                                            |
| `{ uri: 'https://…/a.lottie' }`| a dotLottie archive (a URI whose path ends in `.lottie`)        |
| `'name'`                       | an animation bundled with the native app (iOS main bundle, Android `assets/`) |

Only the path of the URI decides: the query, the fragment and the host name are ignored, and the
test ignores case. So `https://assets5.lottiefiles.com/x.json` is JSON and
`https://x/a.lottie?v=2` is dotLottie.

The NitroUI bundler inlines `.json` imports as objects. It does not package other files, so
importing a `.lottie` file or using a numeric asset (`require('./a.lottie')`) is not supported.
Host dotLottie files remotely or bundle them natively and refer to them by name or URL.

## Text filters

- `textFiltersIOS` replaces the text of the text layer at each `keypath`.
- `textFiltersAndroid` replaces the text of every text layer whose whole text is exactly `find`
  (case-sensitive). A part of a layer's text does not match: `{ find: 'Hello', replace: 'Hi' }`
  does not change a layer that says `Hello world`. This is how lottie-android's `TextDelegate`
  works, and v8 behaves the same.

## Lists

A native `List` reuses cells. A `LottieView` in a reused cell is not unmounted; it gets the props
of the new item. When the new item has the same `source`, `progress` and `autoPlay` as the old
one, nothing changes, so the view keeps the old item's state: a finished non-looping animation
stays on its last frame and does not play again, a looping one continues the old run, and the old
run's `onAnimationFinish` goes to the new item's callbacks.

Pass `recyclingKey` with the item's id in every list row:

```tsx
<LottieView source={animation} recyclingKey={item.id} autoPlay loop={false} layout={{ width: 48, height: 48 }} />
```

A new `recyclingKey` is handled like a new source. The view ends the old run without
`onAnimationFinish`, loads the source again, calls `onAnimationLoaded` and, with `autoPlay`, plays
from `progress`. With `cacheComposition` (the default) the reload is a synchronous cache hit. On a
cache miss (`cacheComposition={false}`, an evicted entry, a URL that is not cached yet) the source
is parsed or fetched again and the cell is empty until it loads.

## Differences from lottie-react-native

- Colors use NitroUI's `processColor`: numbers are `0xRRGGBBAA`, and CSS color strings work.
  `PlatformColor` does not exist in NitroUI.
- Layout and styling use NitroUI's `layout` and `style` props. `containerStyle`, `testID`,
  `onLayout` and the web and Windows props (`webStyle`, `hover`, `direction`,
  `useNativeLooping`, `onAnimationLoop`) are not available.
- `LottieView` is a function component. The ref exposes `play`, `pause`, `resume` and `reset`.
- `LottieView` is a named export as well as the default export.
- New: `recyclingKey` resets a view that a native list reuses for another item (see Lists).
- Breaking: `duration` is applied natively as `compositionDurationMs / duration`, with no
  rounding, for every source kind. v7 and v8 computed `Math.round((op / fr * 1000) / duration)` in
  JavaScript, which rounded the speed to an integer (a `duration` longer than twice the animation
  froze it at speed 0), ignored `ip`, and did nothing for names, URLs and dotLottie. `duration`
  has no effect until the composition is loaded.
- Breaking: `autoPlay` with `loop` and a `progress` seeks to `progress`, then loops the whole
  composition. v8 looped only from `progress` to the end. Use `play(startFrame, endFrame)` for a
  part of the animation.
- Breaking: a `{ uri }` is loaded as dotLottie only when its path ends in `.lottie`. v7 and v8
  tested whether the whole URI contains `.lottie`, which also matched host names such as
  `assets5.lottiefiles.com` and query values.
- `progress` is clamped to 0 to 1, and `NaN` and infinite values become 0. A `NaN` never equals
  itself, so passed through it would look like a new `progress` on every render and restart
  `autoPlay` each time.
- `resume()` while a run is in flight (also one paused because the view left the window) does
  nothing and sends no event.
- A screen hidden by a tab switch or a stack push counts as off-window on iOS only. On iOS the
  run pauses and `play()` waits until the screen shows again; on Android the view stays in its
  window, so `play()` starts at once and `pause()` works as usual.

## Example app

`example/` is a NitroUI app with two tabs:

- **Playground**: every prop and ref method on one view, with an event log. Sources: an imported
  JSON file, a bundled name, a remote JSON URL, a remote dotLottie URL, a bundle-relative dotLottie
  path and a broken URL.
- **Performance**: a recycled 600-row native list, cache on vs off, a grid of up to 100 views,
  mount/unmount churn, a `progress` storm, quick source swaps and the render modes. Each test has a
  Run button that runs a fixed scenario and shows a summary. A HUD shows FPS, dropped frames,
  main-thread busy time and memory, measured natively by the app-local `example/Modules/PerfHud`
  module, and the library's debug counters (`getLottieDebugStats()`, debug builds only, ADR 0018).

ADR 0019 describes the method and keeps the baseline numbers. Simulator and emulator numbers are
not device numbers.

## Development

Design decisions are recorded in [docs/adr](docs/adr/README.md).

The repository root is the published package. The example app in `example/` is a bun workspace
of the root, so one install links the package into the app and shares a single copy of `react`
and `nitro-ui-renderer`. Edits to `src/`, `ios/` and `android/` show up in the app without a
reinstall.

```sh
bun install                 # installs the package and the example, then runs nitro-ui prepare
bun run specs               # regenerates nitrogen/generated after a spec change
bun run typecheck
bun run example:prepare     # links native modules into the example after native changes
bun run example:ios --device <UDID>
bun run example:android --device <adb-serial>
```

## Releasing

Releases follow the [conventional commits](https://www.conventionalcommits.org/) on `main`.
[release-please](https://github.com/googleapis/release-please) keeps a release PR open with the
next version and the `CHANGELOG.md` entry. While the version is below 1.0.0, `feat` bumps the
minor and `fix` or `perf` bumps the patch.

- Each push to `main` publishes `<version>-preview.<run>.g<sha7>` on the `preview` dist-tag.
- Merging the release PR creates the `vX.Y.Z` tag and GitHub release, and publishes that version
  on `latest`.
- CI does not start on the release PR by itself. Close and reopen the PR to run it.
- If a release publish fails, use "Re-run failed jobs" on that Publish run (not "Re-run all
  jobs", which publishes a preview instead).

See [ADR 0020](docs/adr/0020-release-please.md) for the details.

## License

Apache-2.0, like lottie-react-native.
