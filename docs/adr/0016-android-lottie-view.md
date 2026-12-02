# 0016. Android Lottie view

## Status

Accepted

## Context

ADR 0015 and the spec doc comment set the behavior. This record gives the Android choices that
they leave open, and what we checked in the lottie-android 6.7.1 sources and the Android 35 SDK
sources.

**Window exit and entry.** `View.dispatchDetachedFromWindow()` calls `onVisibilityAggregated(false)`
when the view is shown. `ImageView.onVisibilityAggregated()` then calls
`drawable.setVisible(false, false)` (target SDK N or later; the example app targets 36).
`LottieDrawable.setVisible(false)` pauses a running animator and records
`OnVisibleAction.RESUME`; `setVisible(true)` resumes it. `pauseAnimation()` sends neither cancel
nor end. On attach, `onViewAttachedToWindow` listeners run before `onVisibilityAggregated(true)`.
A drawable that is set while the view is detached is made invisible by `ImageView.updateDrawable()`.

Two traps:

- `LottieDrawable.clearComposition()` resets `onVisibleAction` only when the animator is running.
  For a run suspended by window exit it stays `RESUME`, so the next attach would resume playback
  on the new composition.
- `LottieDrawable.pauseAnimation()` and `cancelAnimation()` set `onVisibleAction = NONE` when the
  drawable is not visible. That cancels the library's restore.

**Animator events.** `LottieValueAnimator.cancel()` sends cancel and then end. `playAnimation()`
with animations turned off in system settings ends at once with an end event.

**Frames and ranges.** `LottieValueAnimator.setFrame()` (behind the `progress` setter) moves the
frame and does not stop a running animator. It clamps the frame to the animator's min and max
frames, and `cancelAnimation()` and `pauseAnimation()` keep them, so the range of a
`play(start, end)` run clamps every later seek. A new min and max frame also truncates the current
frame to an integer. `LottieValueAnimator.clearComposition()` resets min and max, so the next
`setComposition()` takes the whole composition. `resumeAnimation()` at the end of the range in its
direction starts again from the other end.

**Color filters.** lottie-android never resolves a key path with two globstars in a row, so v7's
`"$keypath.**"` gives `**.**` for the keypath `**`, which matches nothing. In 6.7.1, removing a
`COLOR_FILTER` callback (`clearValueCallback`) sets the content's filter animation to `null`, and
`draw()` then no longer sets the `Paint` color filter, so the old tint stays.

## Decision

**Window exit and entry** use the library mechanism, with one addition on exit (below). Entry runs only
`pendingStart`. Checked on the emulator: a 14.8 s non-looping run that spent 8 s on another tab
ended 19.9 s after its start, with no `onAnimationFinish` while away. That check tested hiding,
not window exit: a tab switch and a stack push in `nitro-ui-navigation` hide the screen and keep
the view attached (checked with temporary attach and detach logs). Lottie pauses the hidden
drawable through `onVisibilityAggregated(false)`, but `isAttachedToWindow` stays `true`, so for the
start path the view is still in a window: a start runs at once and `pause()` interrupts it. A list
row scrolled out of a native `List` is detached; the re-review checks used that. ADR 0015
("Hidden screens") keeps this rule; on iOS a hidden screen is a window exit. iOS gets the same
result for list rows another way: UICollectionView only hides the cells of its reuse pool, so iOS
treats a hidden cell as a window exit (ADR 0017).

- `View.dispatchDetachedFromWindow()` calls `onVisibilityAggregated(false)` only when the view is
  shown at that moment. A view removed under a hidden ancestor keeps a visible drawable, and its
  animator keeps running off-window. Phase 3 saw this on the emulator: after the perf list screens
  were popped from the navigation stack, 12 of their views were still playing with no window
  (debug counters, ADR 0018). So `onViewDetachedFromWindow` hides a still-visible drawable
  (`setVisible(false, false)`), which is the same call `ImageView` makes. Lottie pauses and records
  the restore, and the next aggregated visibility (`true`) resumes it.
- A source change calls `animationView.cancelAnimation()` before
  `(drawable as? LottieDrawable)?.clearComposition()`, so a suspended run is not restored on the
  new composition.
- `resume()` with a run in flight, also one suspended by window exit, does nothing and sends
  nothing, as on iOS (ADR 0015). Before, it called `resumeAnimation()` on the running animator,
  which restarted its frame clock.
- `play()`, `pause()` and `reset()` interrupt the run in flight with `pauseAnimation()` or
  `cancelAnimation()`, which also cancels the restore of a suspended run.
- A `pendingStart` run from `onViewAttachedToWindow` finds the drawable not yet visible. The
  drawable records the start and runs it from `setVisible(true)` a moment later in the same
  dispatch.

**Run tracking.** One `runInFlight` flag is the finish latch. `play()`, `pause()`, `reset()`, a seek
and a source change clear it before they call into Lottie, so the cancel and end events of our own
calls find it `false`. The view listens only to `onAnimationEnd` and emits `false` when `runInFlight` is
`true`. `resume()` keeps the run in flight and emits nothing. An `autoPlay` start replaces the run
in flight and emits nothing. When that start waits for a window, it clears `runInFlight` and calls
`pauseAnimation()`, which cancels lottie's restore of a run suspended by window exit (spec
`autoPlay`, ADR 0015).

**Seeks, ranges and `resume()`** (spec "Seek", "Whole composition" and "Stored range").

- A seek (a `progress` change with `autoPlay` off) clears `runInFlight` and `pendingStart`, then
  calls `pauseAnimation()`, which stops the animator and cancels the restore of a run suspended
  by window exit. Without a composition it only clears; the load seeks to `progress`.
- Seeks, `reset()`, `play()` without frames, `autoPlay` starts and `resume()` without a stored
  range call `setMinAndMaxProgress(0f, 1f)` first, so a range left on the animator never clamps
  them. Both calls happen only with a composition: without one, `LottieDrawable` queues them and
  runs them on the next composition.
- `play(start, end)` stores its range at the call. `play()` without frames, an `autoPlay` start
  that is not dropped for a pending explicit start, and a source change clear it (as iOS).
- A range run clamps both frames to `composition.startFrame` to `endFrame` first.
  `setMinAndMaxFrame(min, max)` takes integers and sets lottie's max frame to `max + 0.99`.
- `resume()` with a stored range reads the frame first, sets the range and the speed sign, then
  calls `resumeAnimation()` (after it restores the exact frame) when the frame was inside the
  range, else `playAnimation()`, which starts at `startFrame`. Inside is from lottie's bound at
  the start side up to more than 0.01 frame before the clamped `endFrame`; the end side does not
  use lottie's `endFrame + 0.99`. So `resume()` after a finished range run (parked at
  `endFrame + 0.99`) and at exactly `endFrame` plays the range again, as on iOS.
- The window-entry continuation is lottie's own restore (`resumeAnimation()` on the paused
  animator). It jumps only when the frame is exactly at the max frame in the play direction,
  where a run in flight never pauses: a run that reaches it ends or loops in the same frame
  callback. So it never rewinds.
- `resume()` and an `autoPlay` start replace only a pending `autoPlay` start. A pending `play()`
  keeps its range and its seek to `startFrame`.

**Loading.** Each load creates a `LottieTask` and adds a success and a failure listener that check
`loadGeneration`. The task, listeners and generation are stored before the listeners are added,
because a finished task (a cache hit) calls the listener inside `addListener`. A source change and
`dispose()` remove our listeners from the task: `LottieCompositionFactory` shares in-flight tasks
by key between views. Every task gets our failure listener, so lottie's default listener (which
throws for a parse error) is never used.

`LottieTask.addListener()` and `addFailureListener()` call the listener at once when the task
already has a result, and then add it. A task that finished on its executor just before
`addListener()` has also posted its notification to the main thread, so that notification calls
the same listener a second time. Phase 3's source swap test saw this on the emulator as a second
`onAnimationLoaded` for one source (twice in about 3,000 swaps). So a listener acts only while its
task is the current `loadTask` (the first call clears it), and a listener that ran inside
`add*Listener()` is removed again. We do not use `LottieAnimationView.setAnimation*`.

Locations for `sourceURL` and `sourceDotLottieURI`:

| Location | Loader | Cache key |
| --- | --- | --- |
| `http`, `https` | `fromUrl(context, url, key)`; `.lottie` URLs and zip content types load as archives | the URL |
| `file://` or an absolute path | `fromZipStream` (dotLottie) or `fromJsonInputStream` (JSON) on a stream that opens the file at its first read; both close the stream, also on a cache hit, which then opens nothing | the URL |
| a relative path (no scheme) | `fromAsset`, which detects zip archives ("bundle-relative" on Android is `assets/`) | the resolved asset name |
| any other scheme | `onAnimationFailure("Unsupported URL scheme ...")` | none |

v7 looked up a dotLottie name in `res/raw`. NitroUI apps have no React Native asset pipeline, so
that lookup is gone. Neither opening a local file nor parsing happens on the main thread. We do
not check `LottieCompositionCache` ourselves: it is `@RestrictTo(LIBRARY)`.

`dispose()` cancels the animation and then clears the composition, so a disposed view that stays
referenced for a while does not hold the composition.

**Props.** Setters only store. The four source setters set a dirty flag, so an unchanged JSON
source costs no string compare per commit. A dirty flag or a `recyclingKey` change (compared with
the key at the previous `afterUpdate()`) leads to a compare of the selected source with the
applied one. The view reloads when the key changed or the selected source changed, so a change of
a source prop that the precedence does not select loads nothing. Scale type, render mode, layer type and the merge-paths
flag are set only when they change. `resizeMode: 'center'` maps to `ScaleType.CENTER` (no scaling),
like lottie-ios `.center` and the NitroUI `Image`; v7 Android used `CENTER_INSIDE`.

**Color filters.** The prop is converted once per change: a NaN or out-of-range color reports
`onAnimationFailure` once and is skipped. The filters are installed on each new composition, and
again after a merge-paths change, because `enableFeatureFlag` rebuilds the layers and their value
callbacks. The key path is the keypath plus a trailing `**` when it does not end with one. A
removed entry gets a callback whose value is `null`, which makes `draw()` call
`paint.setColorFilter(null)`. Added entries are installed after the removals, so they win.

**Text filters.** An empty array sets no `TextDelegate`, because any delegate switches text from
glyphs to font rendering.

**Fonts.** Font rendering asks the `FontAssetManager` for a typeface. Without a delegate it calls
`Typeface.createFromAsset("fonts/<family>.ttf")`, which throws from `draw()` when the app has no
such file, and the app crashes (seen on the emulator with `textFiltersAndroid` and
`DynamicText.json`, whose font is `Roboto`). v7 and v8 set a `FontAssetDelegate` backed by React
Native's font manager. The view sets its own `FontAssetDelegate` (`AssetOrSystemFonts`): an app
font from `assets/fonts/` (font name, then family; `.ttf`, then `.otf`), else the system font for
the family with the weight of the style name (`Black` is 900, as in v8). Results are cached per
name, family and style.

## Consequences

- Off-window cells do not animate, and a reused cell never restores the previous item's run.
- A run that ends while animations are turned off in system settings reports
  `onAnimationFinish(false)` at once.
- `hardwareAccelerationAndroid: false` (the default) sets `LAYER_TYPE_NONE`, not
  `LAYER_TYPE_SOFTWARE`. v7's JS did not send the prop when it was absent, so its setter never ran
  and the view kept no layer; only an explicit `false` gave a software layer. v8 and our wrapper
  always send `false`, and native code cannot tell absent from `false`, so mapping `false` to a
  software layer would put every view on a CPU-rendered layer by default. An app that wants
  software rendering uses `renderMode: 'SOFTWARE'`, lottie's own software path.
- A `play()` or `resume()` called while the composition loads runs when it loads, also when
  `autoPlay` is `true`: an explicit start wins over `autoPlay` (spec and ADR 0015).
- An unused null-valued color callback stays on a removed key path until the next composition.
  It has no visible effect.
