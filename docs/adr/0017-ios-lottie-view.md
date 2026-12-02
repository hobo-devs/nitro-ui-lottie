# 0017. iOS Lottie view

## Status

Accepted

## Context

ADR 0015 and the spec doc comment set the behavior. This record gives the iOS choices that they
leave open, and what we checked in the lottie-ios 4.6.0 sources (`LottieAnimationLayer.swift`,
`LottieAnimationView.swift`, `LottieAnimationHelpers.swift`, `DotLottieFileHelpers.swift`).

**Window exit and entry.** `LottieAnimationView.animationMovedToWindow()` runs from
`didMoveToWindow` when the view has a superview (ours is always in the container). With
`backgroundBehavior = .pauseAndRestore`, window exit sets `ignoreDelegate` on the run's
completion, removes the animation at its frame and keeps the context. Window entry calls
`updateInFlightAnimation()`, which adds the animation again from that frame with the same
completion. So the completion of a suspended run never reports an interruption.

**Setters that restart.** `loopMode` and `animationSpeed` call `updateInFlightAnimation()` in
`didSet`, also when the value does not change. That also adds a suspended run's saved context
again, so the run plays off-screen.

**Where a run starts.** Both engines start `play(fromFrame:toFrame:)` and `play(completion:)` at
`currentFrame` when it is inside the played range, and at the first frame of the range otherwise.

**Render mode.** Setting `configuration` with another `renderingEngine` rebuilds the layer in
place. It drops the run's context, shows the first frame, and does not call `animationLoaded`.

**dotLottie.** `loadAnimation(from:)` sets the archive's `loopMode`, `animationSpeed` and, when
the archive has images, its own `imageProvider`. It returns without a callback when the archive
has no animation.

**URL loaders.** `LottieAnimation.loadedFrom(url:closure:)` reports every failure as `nil`, so the
HTTP status and the decode error are lost.

**Console output.** NitroUI sends `console.log` to `os_log` at the info level (subsystem = the
app's bundle identifier, category `JavaScript`). `log show` hides info messages unless it gets
`--info`:

```sh
xcrun simctl spawn <udid> log show --last 5m --info --style compact \
  --predicate 'subsystem == "com.example.example" AND category == "JavaScript"'
```

## Decision

**Run tracking.** The view keeps one `run` record (an id and how it started) and a run counter.
Lottie's completion counts only when it reports `finished == true` for the current id; the view
then clears the run and sends `onAnimationFinish(false)`. Every `true` comes from `play()`,
`pause()` and `reset()`, which clear the run before they call the callback, because the handler
can call back into the view. Lottie's `completion(false)` is ignored. We do not use
`isAnimationPlaying` for decisions. `pause()` and `reset()` stop Lottie and clear `pendingStart`
before they send `true`, so a `play()` from the finish handler is not undone.

**Window exit and entry** use the library mechanism. Checked on the simulator: a 15 s
non-looping run that spent about 6 s on another tab ended 20.9 s after its start, on its frame
when the tab came back, with no `onAnimationFinish` while away and one `false` at the end. Window
entry runs `pendingStart` (and the render-mode restart below). A start that must wait calls
`animationView.pause()`, which drops the saved context of a suspended run so that entry does not
restore it.

**Prop application.** `loopMode`, `animationSpeed`, `configuration`, `imageProvider`,
`textProvider` and the color value providers are set only when their value changes. While a run
is suspended off-window, `loop`, `speed` and `duration` changes wait for window entry. `progress`
and `autoPlay` are compared with their values at the previous `afterUpdate()`, which is updated
in every `afterUpdate()`, also with no composition.

**Starts.**

- `play()` and `resume()` with no range: `play(completion:)`, from the current frame.
- `play(start, end)`: seek to `start`, then `play(fromFrame:toFrame:)`. Without the seek a run
  would start at the current frame when it is inside the range.
- `resume()` after `play(start, end)`: the same range without the seek, so it continues from the
  current frame.
- `autoPlay`: seek to `progress` (0 when `progress >= 1`), then `play(completion:)`, so a looping
  run loops the whole composition. v8 used `play(fromProgress:toProgress: 1)`, which loops only
  from `progress` to the end.
- `pendingStart` remembers whether it holds an explicit start (`play()`, `resume()`). An
  `autoPlay` request leaves an explicit pending start in place and runs it when it can (spec,
  ADR 0015). A loaded composition is first seeked to `progress`, then `autoPlay` or the pending
  start runs.
- `resume()` with a run in flight, also a suspended one, does nothing and sends nothing. The spec
  does not say this case; Android also keeps the run and sends nothing (ADR 0016).

**Render mode.** A change keeps the frame (`realtimeAnimationFrame`) and continues the run in
flight with the same id, without a finish. When the view has no window, the run continues on
window entry.

**Sources.**

- JSON parses on the main thread, as ADR 0015 allows for phase 2b.
- `sourceURL` and `sourceDotLottieURI` use our own `URLSession.shared` data task, which also
  reads `file://` URLs. A scheme-less path is relative to the main bundle's resources. Download
  and decode run on the session's queue; the result is applied with `DispatchQueue.main.async`
  only while its `loadGeneration` is current. A failure message names the URL and gives the
  transport error, the HTTP status or the decode error. A source change cancels the task.
- A dotLottie result is loaded with `loadAnimation(from:)`. A file with no animation reports
  `onAnimationFailure`. Because the archive can replace the image provider, the next non-dotLottie
  source sets the `imageAssetsFolder` provider again.

**Cache.** With `cacheComposition`:

| Source | Cache | Key |
| --- | --- | --- |
| JSON | `LottieAnimationCache.shared` | the JSON string |
| name | `LottieAnimationCache.shared` (through `LottieAnimation.named`) | bundle path + name |
| URL | `LottieAnimationCache.shared` | the resolved URL |
| dotLottie | `DotLottieCache.sharedCache` | the resolved URL |

The key spaces do not overlap: JSON starts with `{`, names with `/`, URLs with a scheme. A hit is
applied synchronously in `afterUpdate()`. Android caches URLs by URL too (ADR 0016). With
`cacheComposition: false`, nothing is read from or written to a cache.

**Filters.**

- `colorFilters`: `ColorValueProvider` on `"<keypath>.**.Color"` with the `0xRRGGBBAA` color. A
  change removes all installed providers first, so an empty array clears them. A color that is not
  an integer in `UInt32` range (`NaN`) reports `onAnimationFailure` once per change. Value
  providers belong to the view, so they apply to every later composition.
- `textFiltersIOS`: `DictionaryTextProvider` keyed by keypath; an empty array sets
  `DefaultTextProvider`.
- The `*Android` props are stored and ignored.

**Lifetime.** Every closure captures the view weakly. `deinit` and `dispose()` cancel the URL task.
`dispose()` also increases `loadGeneration` and removes the composition. The renderer does not
call `dispose()` yet (`detachDeletedInstance` has it commented out).

## Consequences

- A rebind never shows the old frame, and the old source's callbacks never reach the new item.
- A remote source in a list is downloaded and parsed once per URL while it stays in the LRU
  cache. A changed file at the same URL is not seen until the entry is evicted.
- A failed load is not retried until the source changes.
- Phase 3 measured off-screen playback in a recycled list: about one cell beyond the visible
  area stays in the window and plays (ADR 0015, ADR 0019).
- `textFiltersIOS` was checked in the simulator in phase 3. `imageAssetsFolder` is not checked
  yet: no example animation has image assets.
