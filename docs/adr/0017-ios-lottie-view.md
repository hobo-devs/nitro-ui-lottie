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

**Frame reads before a display.** `updateInFlightAnimation()` reads `realtimeAnimationFrame`,
which comes from the presentation layer while an animation is playing. Between a `play()` (or a
restore) and the next `display()`, that frame is 0 or the end frame. So a `loopMode` or
`animationSpeed` change right after Lottie's window-entry restore restarted the run there. Checked
on the simulator with the old code: a looping run whose `speed` changed off-window was at frame
179 on entry and at frame 0.6 0.1 s later.

**App foreground.** `animationWillEnterForeground` calls the same restore with no window check.
With the old code, a run suspended by window exit played off-screen after the app came back to
the foreground (`isAnimationPlaying` was `true` with `window == nil`).

**Window move order.** On the iOS 27.2 simulator, UIKit calls `didMoveToWindow` on the subviews
in order and then on the superview, so the container's own callback already ran after Lottie's.
Mounting with `progress` 0.5 and `autoPlay`, and `resume()` of a paused range off-window, worked
with the old code. UIKit does not document this order. `LottieAnimationViewBase.didMoveToWindow`
is `public`, not `open`, so we cannot override it, and on entry Lottie changes no public state
that we could read (our run has no Lottie context then).

**Cells in a list.** `UICollectionView` keeps the cells of its reuse pool as subviews of the
collection view and hides them, so a row scrolled out of a `List` stays in the window and gets no
`didMoveToWindow`. It hides and shows a cell through the cell's layer: KVO on the layer's `hidden`
fired about 200 times in one list run, and KVO on `UIView.isHidden` never did (iPhone 12 Pro,
iOS 27.2.1). The cell keeps the frame of the row it last showed, outside the list's bounds, so
`isHidden` is the only signal.

**Value providers.** `setValueProvider` and `removeValueProvider` return at once while no
composition is loaded, before they change the view's `valueProviders`. That list survives
`animation = nil`, and the next composition gets all of it. `removeValueProvider` matches the
stored keypaths as regular expressions, so a keypath such as `Shape (1).**.Color` does not remove
itself. The main-thread engine matches no keypath with two `**` in a row. `textProvider` is
stored on the view and given to each new layer, so text filters do not have this problem.

**dotLottie temporary files.** `DotLottieFile.loadedFrom(data:filename:)` unzips into
`temporaryDirectory/<filename>` and removes that folder after a good load, not after a failure.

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

**Window exit and entry** use explicit code, because the library mechanism does not hold (see
Context). `backgroundBehavior` stays `.pauseAndRestore`, for the app's background and foreground
while the view is in a window. A zero-size, hidden observer view added after the
`LottieAnimationView` reports window moves after Lottie has handled them. On exit, a run in flight
is paused with `animationView.pause()`, which keeps the frame and drops Lottie's saved context, and
is marked suspended. On entry, Lottie has nothing to restore; the observer continues the
suspended run once with the same id, from the current frame and never with a seek (see "Near the
end" below), then runs `pendingStart`. Checked on the simulator with both engines: a run left
off-window at frame 108.1 continued at 108.1 after an off-window `speed` change, and at 135.1
after an off-window change to `SOFTWARE`; a seek off-window ended the run, and entry did not
continue it; after the app's return to the foreground, the off-window view stayed paused.

**Hidden list cells.** The view also counts as out of the window while any `UICollectionViewCell`
ancestor is hidden. The container keeps one `isAttached` flag: in a window, and no cell ancestor
hidden. All cell ancestors count, not only the nearest: a row of a horizontal list inside a pooled
row of a vertical list has a shown cell of its own, and kept playing when only the nearest cell
was observed (iPhone 17 simulator: 3 views at rest, 0 with all cells). On each window entry the
container walks up its superviews and observes each cell layer's `hidden` with KVO, replacing the
previous observations; window exit drops them. A callback walks up again to read the cells.
A change of `isAttached` runs the window exit or entry code above, and
the start path uses `isAttached` in place of `view.window != nil`. A pooled cell therefore pauses
its run and keeps a start pending; when UIKit shows the cell again, the run continues or the
pending start runs. A rebind to a new item then clears the run as for any source change. The cost
is one superview walk per window entry and per hide or show, with no work per frame. A move of
an ancestor into another cell without a window change is not observed; NitroUI does not do that. Measured on the iPhone 12 Pro: 1 s after a scroll, 0 views played in 6 of 6 runs, against
2, 1, 1, 1, 1 and 1 before (ADR 0019).

The observer depends on UIKit calling siblings in subview order. Debug builds check it. The
container adds a hidden recorder view first, before the `LottieAnimationView`, that sets a flag in
its `didMoveToWindow`. When the observer runs, it calls `assertionFailure` if the recorder has not
seen this move yet (UIKit called the siblings in another order) or if the `LottieAnimationView`
does not come before the observer in `subviews`, and then clears the flag. With both true, Lottie's
handler ran before ours. Release builds have neither the recorder nor the check.

**Prop application.** `loopMode`, `animationSpeed`, `configuration`, `imageProvider`,
`textProvider` and the color value providers are set only when their value changes. `progress`
and `autoPlay` are compared with their values at the previous `afterUpdate()`, which is updated
in every `afterUpdate()`, also with no composition. A suspended run has no Lottie context, so
`loop`, `speed` and `duration` changes apply off-window at once. `contentMode` is set only when
`resizeMode` changes, because its setter lays the view out again.

**Seek.** A `progress` change with `autoPlay` `false` clears the run and `pendingStart` without a
finish, also with no composition, and sets `currentProgress` when a composition is loaded. A
composition that loads later is seeked to `progress` anyway.

**Starts.**

- `play()` and `resume()` with no range: `play(completion:)`, from the current frame.
- `play(start, end)`: seek to `start`, then `play(fromFrame:toFrame:)`. Without the seek a run
  would start at the current frame when it is inside the range.
- Range frames are clamped to `animation.startFrame` to `animation.endFrame` when the run starts,
  because the range can be stored before the composition loads.
- `resume()` after `play(start, end)`: the same range. It continues from the current frame when
  that frame is inside the range (at or after the start frame and more than 0.01 frame before the
  end frame, in the play direction); otherwise it seeks to the start frame first. A finished
  range run plays the range again, as on Android.
- Near the end. The Core Animation engine starts at the current frame only when
  `round(currentFrame)` is inside the played range without its end frame
  (`addNewAnimationForContext`). In the last half frame it starts at the first frame of the range
  instead, so a run that plays once would play again. The main-thread engine clamps the frame and
  has no such edge. So a run that plays once and is within half a frame of its end, when it
  continues (window entry, render mode) or resumes from inside the range, is played with
  `play(fromFrame: currentFrame, toFrame: end)`. A continuation exactly at the end then has no
  length and ends the run. Whole runs that play backwards are left to Lottie. A looping run in
  that last half frame starts its next loop less than half a frame early. Limit: Lottie keeps the
  shortened range as the run's context, so a `loop` change in the less than half a frame that is
  left loops only that part.
- `resume()` with an explicit start pending keeps it unchanged, so a pending `play(start, end)`
  keeps its seek. It replaces only a pending `autoPlay` start.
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
flight with the same id, without a finish. A suspended run continues on window entry. The rebuild
drops Lottie's context, so `loopMode` and `animationSpeed` are set right after it, before the run
continues; there they add no animation. Set after the continuation, before the new layer's first
`display()`, they made `updateInFlightAnimation()` read frame 0 and restart the run there (a
review saw 91.5 jump to 3.3 when `renderMode` and `speed` changed in one commit). A changed
`colorFilters` prop is resolved before the render mode change, so the new layer gets the new
providers, and they are not installed a second time.

**Sources.**

- JSON parses on the main thread, as ADR 0015 allows for phase 2b.
- `sourceURL` and `sourceDotLottieURI` use our own `URLSession.shared` data task, which also
  reads `file://` URLs. A scheme-less path is relative to the main bundle's resources. Download
  and decode run on the session's queue; the result is applied with `DispatchQueue.main.async`
  only while its `loadGeneration` is current. A failure message names the URL and gives the
  transport error, the HTTP status or the decode error. A source change cancels the task.
- `recyclingKey` is compared with its value at the previous `afterUpdate()`. A change takes the
  source-change path, so the same source is cleared and loaded again (synchronously on a cache
  hit), with `onAnimationLoaded` and an `autoPlay` start. A source and key change in one commit
  load once.
- A dotLottie archive is unzipped under a new UUID name for each load, because a name from the
  URL can be empty (the whole temporary directory) or shared by two loads. A failed load's files
  are removed.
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
applied synchronously in `afterUpdate()`. Android caches URLs by URL too (ADR 0016). For a
name, we read the cache with the key `LottieAnimation.named` uses (`Bundle.main.bundlePath + "/" +
name`) before we call it, so the debug counters see a hit as a hit. With
`cacheComposition: false`, nothing is read from or written to a cache.

**Filters.**

- `colorFilters`: `ColorValueProvider` with the `0xRRGGBBAA` color on `"<keypath>.**.Color"`;
  an empty keypath gives `"**.Color"`, and `"**"` or a keypath that ends in `".**"` gives
  `"<keypath>.Color"`. The prop is resolved once per change; a color that is not an integer in
  `UInt32` range (`NaN`) reports `onAnimationFailure` once per change. So does a keypath that
  contains a line break (any character in `CharacterSet.newlines`), and the entry is skipped.
  Lottie's `AnimationKeypath.matches` builds a regular expression from the keypath, and its `.`
  does not match line terminators, so `**.Color` would not remove that provider, and it would
  stay on the view across cell reuse. We reject instead of removing by exact keypath, because
  that regular expression also breaks on names such as `Shape (1)`. The providers are
  installed only while a composition is loaded: after each load, on a change while loaded, and
  again after a render mode change (for a fixed order). They are removed before the composition
  is cleared. One `removeValueProvider(for: "**.Color")` removes them all, because every one
  ends in `Color`.
- `textFiltersIOS`: `DictionaryTextProvider` keyed by keypath; an empty array sets
  `DefaultTextProvider`.
- The `*Android` props are stored and ignored.

**Lifetime.** Every closure captures the view weakly. `deinit` and `dispose()` cancel the URL task.
`dispose()` also increases `loadGeneration`, removes the composition, and sets the three callbacks
and the window hook to `nil`. The renderer does not
call `dispose()` yet (`detachDeletedInstance` has it commented out).

## Consequences

- A rebind never shows the old frame, and the old source's callbacks never reach the new item.
- A remote source in a list is downloaded and parsed once per URL while it stays in the LRU
  cache. A changed file at the same URL is not seen until the entry is evicted.
- A failed load is not retried until the source changes.
- A row scrolled out of a `List` pauses, although UICollectionView keeps its cell in the window
  (ADR 0015, ADR 0019). The check depends on UIKit hiding pooled cells through the layer's `hidden`
  property; if a later iOS removes them from the window instead, window exit covers it.
- `textFiltersIOS` was checked in the simulator in phase 3. `imageAssetsFolder` is not checked
  yet: no example animation has image assets.
