# 0015. Playback, window and cell reuse

## Status

Accepted. Amended after the code review: `recyclingKey` for list rows with the same source,
the rules for seeks, `reset()` and `resume()` with a stored or pending range, and the window exit
and entry mechanism, which is now per platform (ADR 0016, ADR 0017). Amended again: hidden
navigation screens. Amended again: on iOS a hidden list cell counts as out of the window.

## Context

**Starts.** Phase 1 starts playback from two places on each platform: `applyCompositionDependent()`
starts `autoPlay`, and the window-entry hook (`LottieContainerView.onMoveToWindow` on iOS,
`OnAttachStateChangeListener` on Android) starts it again when the view is not playing. The spec
said `play()` "waits until the view is in a window", but phase 1 does not defer it.

lottie-ios 4.6.0 does not queue `play()` until the view has a window. `waitingToPlayAnimation`
in `LottieAnimationView.swift` is never set to `true`, so `play()` sets the animation up at once
(the Core Animation engine builds it at the next `display()`). Any second `play()` while a run is
in flight replaces it, and lottie-ios calls the first completion with `false`, which phase 1
reports as `onAnimationFinish(true)`. We did not reproduce the exact trigger. The window-entry
check alone does not explain it: `CoreAnimationLayer.isAnimationPlaying` reports `true` for a
pending configuration. Phase 1 also restarts `autoPlay` on every commit where the view is not
playing. Two start paths make this class of bug possible, so we remove one.

**Window exit and entry.** We expected both libraries to pause a run when the view leaves the
window and resume it when the view comes back, without a completion or end event. On Android
this holds, with one addition for a view removed under a hidden parent (ADR 0016). On iOS it did
not hold (ADR 0017):

- iOS: with `backgroundBehavior = .pauseAndRestore`, `animationMovedToWindow()` calls
  `updateAnimationForBackgroundState()`, which sets `ignoreDelegate`, removes the animation and
  keeps the context. On entry, `updateInFlightAnimation()` adds it again with the same completion.
- Android: `LottieDrawable.setVisible(false)` pauses a running animator and records
  `OnVisibleAction.RESUME`; `setVisible(true)` resumes it (checked in the 6.7.1 bytecode).
  `pauseAnimation()` sends neither cancel nor end. `ImageView` makes its drawable invisible on
  detach through `onVisibilityAggregated` (checked in the Android SDK source and on the emulator;
  see ADR 0016).

**Native lists.** `List` (nitro-ui-renderer) renders each native cell as a React portal keyed by
the native cell id. When UIKit or RecyclerView reuses a cell, `List.tsx` re-renders the same
React subtree with the new item inside `renderer.flushSync`. A `LottieView` in a reused cell is
not unmounted. It gets a prop update, usually with a new `source`. The native views get no
prepare-for-reuse signal: `NativeListCell` (iOS) has no `prepareForReuse` override and the
Android adapter only binds. The only signals are window exit and entry and `afterUpdate()`.
Android RecyclerView detaches recycled views from the window. UICollectionView does not: it keeps
the cells of its reuse pool as subviews and hides them (see Consequences).

A rebind to an item with the same `source`, `progress` and `autoPlay` changes no prop, so
`afterUpdate()` sees nothing. With `autoPlay` and `loop={false}`, row B shows row A's last frame
and never plays. With `loop`, row B continues row A's run, and row A's finish event goes to row B's
callbacks. Native code cannot detect this case by itself.

**Reversed ranges.** lottie-ios plays `play(fromFrame:toFrame:)` with `fromFrame > toFrame`
backwards. lottie-android 6.7.1 throws `IllegalArgumentException` from
`LottieValueAnimator.setMinAndMaxFrames` when min > max, so v8's pass-through crashes on
Android. v7 Android swapped the frames and called `reverseAnimationSpeed()`, which changed the
stored speed for good.

**Clearing.** Phase 1 Android calls `animationView.clearAnimation()`. That is
`android.view.View.clearAnimation()`, which stops view animations and leaves the composition.
`LottieAnimationView.clearComposition()` is private. `LottieDrawable.clearComposition()` is
public.

**Main-thread cost.** JSON is parsed on the main thread. While a list scrolls, a parse per bound
cell causes dropped frames. Phase 1 Android uses `json.hashCode().toString()` as the cache key,
which can collide, and phase 1 iOS does not cache JSON at all.

- lottie-android: `LottieCompositionFactory` returns a finished `LottieTask` on a cache hit, and
  its listener runs at once. On a miss it parses on its background executor and calls the
  listener on the main thread. `LottieCompositionCache` is an `LruCache` with 20 entries.
- lottie-ios: `LottieAnimationCache.shared` is a `DefaultAnimationCache`, an LRU cache with 100
  entries keyed by `String`. `LottieAnimation.from(data:)` is a pure decode and can run off the
  main thread.

## Decision

**One start path.** A start is `play()`, `resume()` or an `autoPlay` start. All go through one
function:

- If the view is in a window and a composition is loaded, start now.
- Otherwise store the start in one `pendingStart` slot. `play()` and `resume()` are explicit
  starts. `play()` replaces any earlier start. `resume()` replaces only an `autoPlay` start and
  keeps a pending explicit start (see "Seeks, `reset()` and the stored range"). An `autoPlay` start
  replaces only an earlier `autoPlay` start, never an explicit one: the app's own call wins. A replaced start never ran, so it emits nothing.
- When a composition loads while an explicit start is pending, that start runs and `autoPlay`
  requests no start of its own. With nothing pending, `autoPlay` requests its start as usual.
- `pendingStart` runs, and is cleared, at the first moment both conditions are true: on window
  entry, or after a composition loads (end of `applyCompositionDependent()`).
- `pause()`, `reset()`, a source change (also a `recyclingKey` change) and a seek with `autoPlay`
  `false` clear `pendingStart`.
- Window entry runs `pendingStart` and continues a run suspended by window exit (below); it
  starts nothing else. There is no separate `autoPlay` check on window entry.

"In a window" is `view.window != nil` on iOS (the container) and
`animationView.isAttachedToWindow` on Android. On iOS the nearest `UICollectionViewCell` ancestor,
if any, must also not be hidden; hiding it is a window exit and showing it a window entry
(ADR 0017).

**`autoPlay`** requests a start from `progress` (from 0 when `progress >= 1`) only when:

1. a composition finishes loading while `autoPlay` is `true`,
2. `autoPlay` changes from `false` to `true`, or
3. the `progress` prop changes while `autoPlay` is `true`. "Changes" compares the prop with its
   value at the previous `afterUpdate()`, not with the current frame. `reset()` and playback do not
   change it. (Phase 1 compares with `appliedProgress`, which `reset()` sets to 0, so a non-zero
   `progress` restarts `autoPlay` on the next commit after `reset()`.)

A commit that changes nothing of this does not restart a run that ended, was paused or was reset.
Window entry does not either. `true -> false` does not stop playback.

An `autoPlay` start that is not dropped for a pending explicit start replaces the run in flight
without `onAnimationFinish`, as a seek does. When the start must wait for a window, the run in
flight (also one suspended by window exit) ends at once: it does not continue on window entry,
`pause()` and `reset()` send nothing for it, and `resume()` is not ignored. Before, Android kept
such a run in flight while the start waited, so `pause()` sent `onAnimationFinish(true)` and
`resume()` did nothing, while iOS ended it. This differs from v8, which
restarted a finished non-looping run on every commit.

An `autoPlay` start seeks to `progress`, then plays the whole composition. With `loop`, every
later loop plays the whole composition too, from its first frame. v8 played from `progress` to the
end (`play(fromProgress:toProgress: 1)`), so it looped only that part. The maintainer confirmed
this as an intended breaking change.

**Window exit and entry.** On exit a run in flight pauses at its frame, with no
`onAnimationFinish`. On entry it continues once, from that frame. It never rewinds, also near or
at the run's end: a run at its end then ends with `onAnimationFinish(false)`, a natural end. This
is the required result.
The mechanism is per platform:

- Android: the library. `LottieDrawable` visibility pauses and resumes the animator. On exit the
  view also hides a drawable that is still visible, because a view removed under a hidden parent
  does not get that call from `ImageView` (ADR 0016).
- iOS: explicit code. On exit the view pauses the run and marks it suspended. A hidden observer
  view, added after the `LottieAnimationView`, continues it once on entry. Lottie's own
  `.pauseAndRestore` restore, followed by a `loopMode` or `animationSpeed` setter, restarted the
  run at frame 0 or the end frame, and the app's return to the foreground played a suspended run
  off-window (ADR 0017).

A run suspended by window exit is still in flight. `play()`, `pause()` and `reset()` on it send
`onAnimationFinish(true)` and cancel its continuation on entry. A seek and an accepted `autoPlay`
start end it without a finish. The library does not report a
suspended run through its completion, so native code tracks the run in flight itself and does
not depend on the library's completion for a suspended or interrupted run.

**Hidden screens.** A screen that `nitro-ui-navigation` hides (a tab switch or a stack push) gets
no special handling. Only "in a window" counts; the view has no visibility check. The iOS hidden
list cell (see "One start path") is part of "in a window": it looks only at the nearest
`UICollectionViewCell`, which UIKit hides when it puts the cell in its reuse pool. There
is no reliable cross-platform signal for "hidden by navigation", and a visibility check would add
a second start-deferral path on both platforms for a small gain. What happens depends on what
each platform's navigation does with the hidden view:

- Android: the view stays attached (ADR 0016), so it is in a window. A run in flight keeps its
  state, `play()`, `autoPlay` and `resume()` start at once and do not wait, and `pause()`
  interrupts the run as usual. Lottie stops drawing the hidden view through
  `onVisibilityAggregated(false)`.
- iOS: `UITabBarController` and `UINavigationController` remove the hidden screen's view from the
  window, so a tab switch or a push is a window exit and the rules above apply. Checked on the
  iOS 27.2 simulator with the debug counters (ADR 0018): with the Playground tab's looping
  `autoPlay` view and a temporary looping `autoPlay` view added for this check to the Performance
  tab's first screen, the pushed churn screen showed 2 views alive, 0 in a window and 0 playing.

A real window exit, such as a native `List` row scrolled out of view or an unmount, follows the
window exit and entry rules on both platforms.

**`play(startFrame, endFrame)`.** Both frames, or neither.

- Neither: play the whole composition from the current frame, as v8 (iOS
  `play(completion:)`; Android restores the full min and max frames, then `resumeAnimation()`).
  The applied speed is `effectiveSpeed` with its sign.
- Both: the range sets the direction. `start > end` plays backwards on both platforms. The sign
  of `speed` is ignored for a range run.
  - iOS: `play(fromFrame:toFrame:loopMode:completion:)` with the frames as given, and
    `animationSpeed = |effectiveSpeed|` for that run.
  - Android: `setMinAndMaxFrame(min(start, end), max(start, end))`, applied speed
    `-|effectiveSpeed|` when reversed and `+|effectiveSpeed|` otherwise, then `playAnimation()`.
- The stored `speed` prop never changes. `resume()` keeps the last range and its direction. A
  later `speed` or `duration` change keeps the direction of the run in flight.

**Seeks, `reset()` and the stored range.** Both platforms follow these rules. iOS did most of this
before the code review; Android is changed to match.

- A `progress` change with `autoPlay` `false` is a seek. It ends a run in flight without
  `onAnimationFinish` (also a run suspended by window exit, which then does not continue), clears
  `pendingStart`, and parks at `progress`. It does this also when no composition is loaded yet;
  the composition then loads at `progress`. With `autoPlay` `true` a `progress` change requests a
  start instead (see `autoPlay` above).
- `progress` and `reset()` address the whole composition, not the range of an earlier
  `play(start, end)`. Progress 0 to 1 maps to the first to last frame of the composition, and
  `reset()` goes to the first frame. On Android the min and max frames that a range run leaves on
  the animator must not clamp them.
- `play(start, end)` stores its range and direction, and only `resume()` uses them. A start without
  a range (`play()` with no frames, an `autoPlay` start) and a source change clear the stored range.
  A seek, `reset()` and `pause()` keep it. `resume()` with a stored range plays that range in its
  direction, from the current frame when that frame is inside the range, else from `startFrame`.
- A range run first clamps both frames to the composition's frame bounds. A frame is inside the
  range when it is at or after `startFrame` and strictly before `endFrame` in the play direction,
  by more than 0.01 frame. So `resume()` after a finished range run plays the range again on both
  platforms. Before, iOS compared the unclamped frames (`play(10, 200)` on a 0 to 179
  composition, finished at 179, counted as inside and lottie restarted at 0) and treated the last
  half frame as the end, and Android compared with lottie's max frame, which is `endFrame + 0.99`,
  so a frame at `endFrame` counted as inside. Neither library rule fits: the lottie-ios Core
  Animation engine rounds the frame and lottie-android adds 0.99, so both platforms decide
  themselves (ADR 0016, ADR 0017).
- `resume()` while an explicit start is pending keeps that start unchanged: a pending
  `play(start, end)` keeps its range, its direction and its seek to `startFrame`. `resume()`
  replaces only a pending `autoPlay` start. Before, iOS kept the range but dropped the seek to
  `startFrame`, and Android replaced the pending range with a plain resume.

**`resume()` with a run in flight** does nothing and sends no event, on both platforms. This also
holds for a run suspended by window exit: the run continues on window entry, as before. The
maintainer confirmed this rule.

**`onAnimationFinish`** is sent at most once per run:

- `false` when a non-looping run reaches its end.
- `true` for the run in flight when `play()`, `pause()` or `reset()` interrupts it, before a new
  run starts.
- Never for changes applied in `afterUpdate()` (source change or clear, a `recyclingKey` change,
  a seek, an `autoPlay` restart, `speed`, `duration` or `loop` changes) and never for window exit
  or entry.

**Source change, including a rebind in a reused list cell.** In `afterUpdate()`:

1. Increase `loadGeneration`, clear `pendingStart`, and reset the applied playback state so the
   new composition starts from `progress`. This includes the stored range of `play(start, end)`.
   The baseline for `progress` and `autoPlay` changes stays the value at the previous
   `afterUpdate()`, also across a source or key change.
2. End the current run without `onAnimationFinish`.
3. Remove the old composition before the new load starts, so the old frame is never drawn. On a
   cache hit the new composition is set in the same `afterUpdate()`.
4. Drop a stale asynchronous result (ADR 0014).

**`recyclingKey`.** An optional public prop, the same idea as expo-image's `recyclingKey`. The app
passes an item id in list rows. The wrapper sends it to the native prop
`recyclingKey: string | undefined`. A source change is a change of the selected source, a change
of `recyclingKey`, or both; both in one commit are one source change. "Change" compares with the
value at the previous `afterUpdate()`, and `undefined` is a value. A `recyclingKey` change with the
same source runs steps 1 to 4 and loads the same source again: a cache hit applies synchronously,
`onAnimationLoaded` fires for the new item, and `autoPlay` requests a start as for any newly
loaded composition. Without a cache hit (`cacheComposition` `false`, an evicted entry, a URL not
cached yet) it parses or fetches again, and the cell is empty until it loads. With no source, a key
change does steps 1 to 3 and loads nothing. We chose an explicit key over a native reuse signal
because the renderer has none (see Context), and over a remount (a React `key` on the `LottieView`),
because a remount creates a new native view on every rebind, which cell reuse is there to avoid.

**Clearing the source** (no source prop set) does steps 1 to 3 and loads nothing. iOS sets
`animationView.animation = nil`. Android calls `(animationView.drawable as? LottieDrawable)
?.clearComposition()`, with `onAnimationFinish` suppressed for the cancel it causes.

**Composition cache.** When `cacheComposition` is `true`, parsed compositions are cached with
collision-free keys in a bounded cache:

- JSON: the JSON string itself. Not a 32-bit hash.
- Name: the resolved asset name.
- iOS uses `LottieAnimationCache.shared` (LRU, 100 entries) for names and JSON.
- Android uses lottie-android's `LottieCompositionCache` (LRU, 20 entries) through
  `LottieCompositionFactory.fromJsonString(json, key)` and `fromAsset(context, name, key)`, with
  `key = null` when `cacheComposition` is `false`.

**Where parsing runs.** View updates stay synchronous. A cache hit is applied synchronously in
`afterUpdate()`. A cache miss can parse off the main thread, if the result is applied on the main
thread and only while its `loadGeneration` is current.

- Android uses the `LottieCompositionFactory` task directly. Its listener and failure listener
  check `loadGeneration`, then call `animationView.setComposition(composition)`. The port does not
  use `LottieAnimationView.setAnimation*`, because that view gives no public way to cancel its
  load when the source is cleared.
- iOS parses on the main thread in phase 2b. Moving a cache miss to a background queue is allowed
  by this record. Phase 3 measures it with the list demo. The cost is an empty frame until the
  parse finishes.
- The wrapper caches `JSON.stringify` per animation object in a `WeakMap`, so rows that share an
  imported animation object serialize it once.

## Consequences

- One code path starts deferred playback, which removes the iOS double start.
- Off-screen list cells do not animate on either platform. Android detaches them. iOS needed
  another signal: UICollectionView keeps the cells of its reuse pool as hidden subviews, so they
  stay in the window and played on. Phase 3 first measured 1 or 2 such views 1 s after a scroll
  (ADR 0019). Logs of every cell on an iPhone 12 Pro (iOS 27.2.1) showed that each of them was a
  pooled cell: no index path, not in `visibleCells`, `isHidden` set, the frame of the row it last
  showed (row 7 at y = 532 while the list was at y = 15,017). The cells left outside a list that
  got shorter are pooled cells too: hidden, with the rows they showed before. With cell
  prefetching turned off for a test (`isPrefetchingEnabled = false`), the hidden cells and the
  counts were the same, so none was a prefetched cell. iOS now treats a hidden cell as a window exit (ADR 0017), and 1 s after a scroll 0 views
  play in 6 of 6 runs.
- A rebind shows the new animation, or nothing while it loads, but never the old frame.
- Callbacks of the old source never reach the new item. For a rebind with the same source this
  holds only when the app passes `recyclingKey`. The README recommends it for every list row.
- Android cache-miss loads finish in a later turn, so `onAnimationLoaded` can arrive after the
  cell is on screen. The generation guard makes this safe.
- Breaking change from v8: `autoPlay` with `loop` and a non-zero `progress` loops the whole
  composition, not only the part from `progress` to the end. An app that needs the old result can
  call `play(startFrame, endFrame)` with the frame range it wants.
