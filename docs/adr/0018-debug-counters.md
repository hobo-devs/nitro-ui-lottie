# 0018. Debug counters

## Status

Accepted

## Context

Phase 3 adds performance tests to the example app (ADR 0019). Some of the claims they check
cannot be seen from JavaScript:

- **Parse or cache hit.** On iOS a JSON cache miss parses synchronously, like a hit, so the
  `onAnimationLoaded` timing does not tell them apart. Only the total bind time changes.
- **Live native views.** The renderer never calls `dispose()` (ADR 0017), and a leaked view is
  not in the view hierarchy. A walk of the hierarchy cannot find it.
- **Off-screen rows.** `List` gives no visibility or scroll callback, so JavaScript cannot tell
  whether a row that left the screen still animates. ADR 0015 leaves this open for iOS.
- **Stale results.** The generation guard (ADR 0014) drops a stale load result without a callback.
  JavaScript can show that no stale event arrived. It cannot show that a stale result existed and
  was dropped.

An app-local module (the example's `PerfHud`) can measure frames and memory, but it cannot reach
the view's private load state.

## Decision

The library gets a small debug-only API.

- Spec: `src/specs/LottieDebug.nitro.ts` declares a `LottieDebug` hybrid object with `isEnabled`,
  `getStats()` and `resetCounters()`. `src/debug.ts` exports `getLottieDebugStats()` and
  `resetLottieDebugCounters()` from the package.
- It is on only in debug builds: iOS `#if DEBUG` (the package defines `DEBUG` for Swift in the
  debug configuration), Android when the app is debuggable (`ApplicationInfo.FLAG_DEBUGGABLE`).
  In other builds `isEnabled` is `false`, `getStats()` returns zeros and the views record nothing.
- Counters are plain integers that only the main thread changes. Each view adds itself to a
  weak registry when it is created.
- `getStats()` counts the registry on demand: views alive, in a window, visible (in a window, not
  hidden, and with some part inside the window and every clipping ancestor; Android
  `getGlobalVisibleRect`; views on top are not considered), playing, and playing but not visible.
  "Playing" is iOS `LottieAnimationView.isAnimationPlaying` and Android
  `LottieAnimationView.isAnimating`.
- Load counters: main-thread loads and their total time (iOS JSON and name loads that are not a
  cache hit), background loads (iOS URL loads, Android factory tasks that do not finish at once),
  cache hits, compositions shown, failures, loads abandoned by a source change while in flight,
  and stale results dropped by the generation guard. Android has no main-thread loads, and it
  counts a task that finishes inside `addListener` as a cache hit. iOS cancels the URL task of an
  abandoned load, and its cancelled result is also counted as a dropped stale result.
- `resetCounters()` sets the load counters to zero. It does not change the registry.

## Consequences

- The perf tests can show parse and cache counts, live views, off-screen playback and dropped
  stale results without guessing from timing.
- "Alive" counts views that native code still holds. A view is released only after the JavaScript
  garbage collector frees its hybrid object (and, on Android, after the Java collector runs), so
  the number lags behind an unmount.
- The API is part of the published package, but it does nothing in release builds. Apps must not
  depend on its numbers.
- New load paths must update the counters, or the tests report wrong numbers.
