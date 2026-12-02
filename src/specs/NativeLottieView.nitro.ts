import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type {
  LottieColorFilter,
  LottieRenderMode,
  LottieResizeMode,
  LottieTextFilterAndroid,
  LottieTextFilterIOS,
} from './LottieTypes'

export * from '#nitro/NativeLottieView'

/**
 * The native Lottie view. This is the internal prop surface; `LottieViewProps` is the public API
 * and the `LottieView` wrapper translates between them.
 *
 * Contract for implementations:
 * - JavaScript runs on the main/UI thread. Setters, `afterUpdate()`, methods and callbacks all run
 *   there synchronously. Never hop threads to apply a prop or run a method.
 * - Setters only store. Everything is applied once per React commit from `afterUpdate()`, which the
 *   renderer calls after each batch of setters (also on creation, before the view has a window).
 * - `undefined` means absent. Unlike React Native, NitroUI prop setters never send `null`, so the
 *   v8 `''` / `-1` sentinels are not used.
 * - The wrapper always sends every prop with its default applied, so initial native values only
 *   matter before the first `afterUpdate()`.
 * - Source precedence when more than one is set: json > name > dotLottie > url.
 *
 * Sources and list reuse (ADR 0015). A `LottieView` in a reused list cell is not unmounted; it gets
 * a prop update with a new source. There is no prepare-for-reuse signal. A rebind to an item with
 * the same source changes no source prop, so the app passes `recyclingKey` (an item id) to mark it.
 * A source change is a change of the selected source, a change of `recyclingKey`, or both. "Change"
 * compares with the value at the previous `afterUpdate()`; `undefined` is a value, so `'a' ->
 * undefined` is a change. Both in one commit are one source change. On a source change, including a
 * change to no source, `afterUpdate()` must:
 * 1. Increase `loadGeneration`, clear `pendingStart`, and reset the applied playback state so the
 *    new composition starts from `progress`. The applied playback state includes the stored range
 *    of `play(start, end)`. It does not include the baseline for `progress` and `autoPlay` changes:
 *    that is always the value at the previous `afterUpdate()`, also across a source or key change,
 *    so the next commit does not see a change that did not happen.
 * 2. End the current run without `onAnimationFinish`.
 * 3. Remove the old composition before the new load starts, so the old frame is never drawn
 *    (iOS `animationView.animation = nil`; Android `(animationView.drawable as? LottieDrawable)
 *    ?.clearComposition()`, not `View.clearAnimation()`). With no source, load nothing more.
 * 4. Load the new source. A cache hit is applied synchronously in this `afterUpdate()`. A cache
 *    miss may parse off the main thread; apply its result on the main thread only while its
 *    `loadGeneration` is current. Android loads through `LottieCompositionFactory` tasks
 *    (`fromJsonString(json, key)`, `fromAsset(context, name, key)`) and calls
 *    `animationView.setComposition()` from the guarded listener. iOS parses on the main thread.
 * A `recyclingKey` change with the same source runs all four steps and loads the same source again.
 * It is cheap only on a cache hit (applied synchronously). Without a hit (`cacheComposition`
 * `false`, an evicted entry, a URL not yet cached) it parses or fetches again, and the view is empty
 * until it loads. Each load that finishes calls `onAnimationLoaded`, so the new item gets it, and
 * `autoPlay` requests a start as for any newly loaded composition. With no source, a key change does
 * steps 1 to 3 and loads nothing.
 *
 * Playback (ADR 0015). "In a window" is `view.window != nil` on iOS (the container) and
 * `animationView.isAttachedToWindow` on Android. On iOS no `UICollectionViewCell` ancestor may be
 * hidden either: `UICollectionView` keeps the cells of its reuse pool in the window as hidden
 * subviews, so hiding such a cell is a window exit and showing it a window entry. This includes
 * the outer cell of a nested list (ADR 0017).
 * - One start path. `play()`, `resume()` and an `autoPlay` start all call one function. It starts
 *   now when the view is in a window and a composition is loaded. Otherwise it stores the start in
 *   one `pendingStart` slot. `play()` and `resume()` are explicit starts. `play()` replaces any
 *   earlier start; `resume()` replaces only an `autoPlay` start and keeps an explicit one (see
 *   below); an `autoPlay` start replaces only an earlier `autoPlay` start and never an explicit
 *   one. A replaced start emits nothing. When a composition loads with an explicit start pending, that
 *   start runs and `autoPlay` requests nothing. `pendingStart` runs
 *   and is cleared on window entry or after a composition loads, at the first moment both
 *   conditions are true. Window entry starts nothing but `pendingStart` and a run suspended by
 *   window exit (below). `pause()`, `reset()`,
 *   a source change (also a `recyclingKey` change) and a seek (below) clear it. lottie-ios 4.6.0
 *   does not queue `play()` until a window, so this deferral is ours on both platforms.
 * - Window exit pauses a run in flight at its frame, without `onAnimationFinish`; window entry
 *   continues it once, from that frame. It never rewinds, also near or at the run's end (a run at
 *   its end then ends with `onAnimationFinish(false)`, a natural end). This result is required; the mechanism is per platform.
 *   Android uses `LottieDrawable` visibility, and on exit hides a drawable that is still visible
 *   (a view removed under a hidden parent) (ADR 0016). iOS pauses explicitly on exit and
 *   continues from an observer view on entry, because lottie-ios's own restore jumped the frame
 *   when a setter ran after it (ADR 0017). A run suspended by window exit is still in flight:
 *   `play()`, `pause()` and `reset()` on it send `onAnimationFinish(true)` and cancel its
 *   continuation on entry. An accepted `autoPlay` start ends it without a finish (see `autoPlay`).
 *   Track the run in flight yourself; do not depend on the library's
 *   completion for a suspended run.
 * - Hidden screens. The view has no visibility check: only "in a window" counts. On iOS that
 *   includes the hidden list cell above, which is a reuse signal, not a visibility check. On
 *   Android a tab switch or stack push in `nitro-ui-navigation` keeps the view attached, so it is
 *   not a window exit: a run keeps its state, `play()`, `autoPlay` and `resume()` start at once,
 *   and `pause()` interrupts normally. On iOS `UITabBarController` and `UINavigationController`
 *   take the hidden view out of the window, so the window exit and entry rules apply (ADR 0015).
 * - Seek. A `progress` change while `autoPlay` is `false` ends a run in flight without
 *   `onAnimationFinish` (also a run suspended by window exit, which then does not continue), clears
 *   `pendingStart`, and parks at `progress`. It does this also when no composition is loaded yet;
 *   the composition then loads at `progress`. With `autoPlay` `true`, a `progress` change requests
 *   a start instead (see `autoPlay`).
 * - Whole composition. `progress` and `reset()` address the whole composition, never the range of an
 *   earlier `play(start, end)`: progress 0 to 1 maps to the composition's first to last frame, and
 *   `reset()` goes to its first frame. A range left on the player (Android min and max frames) must
 *   not clamp them.
 * - Range frames. A range run first clamps both frames to the composition's frame bounds (iOS
 *   `animation.startFrame` to `endFrame`, Android `composition.startFrame` to `endFrame`). A frame
 *   is inside the range when it is at or after `startFrame` and strictly before `endFrame` in the
 *   play direction, by more than 0.01 frame.
 * - Stored range. `play(start, end)` stores its range and direction. Only `resume()` uses it. A start
 *   without a range (`play()` with no frames, an `autoPlay` start) and a source change clear it. A
 *   seek, `reset()` and `pause()` keep it. `resume()` with a stored range plays that range in its
 *   direction: from the current frame when that frame is inside the range, else from its
 *   `startFrame`. So `resume()` after a finished range run (at or past `endFrame`) plays the range
 *   again.
 * - `resume()` with an explicit start pending keeps that start unchanged. A pending
 *   `play(start, end)` keeps its range, its direction and its seek to `startFrame`. `resume()`
 *   replaces only a pending `autoPlay` start.
 * - `effectiveSpeed` is `compositionDurationMs / duration` when `duration` is set, else `speed`.
 *   `speed`, `duration` and `loop` changes apply to a run in flight without ending it.
 * - `onAnimationFinish` is sent at most once per run: `false` when a non-looping run reaches its
 *   end; `true` for the run in flight when `play()`, `pause()` or `reset()` interrupts it, before a
 *   new run starts. Never for changes applied in `afterUpdate()` (a source or `recyclingKey`
 *   change, a seek, an `autoPlay` restart, `speed`, `duration` or `loop` changes) and never for
 *   window exit or entry.
 *
 * Composition cache (ADR 0015). With `cacheComposition`, cache parsed compositions in a bounded
 * cache with collision-free keys: the JSON string itself (not a 32-bit hash), the resolved
 * asset name, or the resolved URL for `sourceURL` and `sourceDotLottieURI`. iOS:
 * `LottieAnimationCache.shared` (LRU, 100 entries) for names, JSON and JSON URLs, and
 * `DotLottieCache.sharedCache` for dotLottie URLs (ADR 0017). Android: lottie-android's
 * `LottieCompositionCache` (LRU, 20 entries) through the factory `key`; pass `null` when
 * `cacheComposition` is `false`.
 *
 * Callbacks (ADR 0014):
 * - Call each callback synchronously on the main thread when its event happens, also from inside
 *   `afterUpdate()` or a method. Never post a callback to a later main-loop turn. The wrapper
 *   queues events that arrive before its refs attach and delivers them from a layout effect.
 * - Read the callback property when the event happens. It is `undefined` after unmount.
 * - Keep a `loadGeneration` counter and increase it on every source change, including a clear.
 *   Apply and report an asynchronous load result (success or failure) only when its generation is
 *   still current. Drop a stale result without a callback.
 * - iOS: `do { try callback.callSync(arguments) } catch { UIErrorHandler.report(error) }`.
 * - Android: `callback.callOnUI(arguments)` (`com.margelo.nitro.core`). It wraps `callSync` in
 *   `RuntimeResources.whenActive` and reports errors to `GlobalErrorHandler`.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridNativeLottieView' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridNativeLottieView' } })
export declare class NativeLottieView extends View {
  public constructor()

  /** A bundled animation name: iOS main bundle, Android `assets/` (`.json` appended when extensionless). */
  sourceName: string | undefined
  /** A serialized animation JSON document. */
  sourceJson: string | undefined
  /** A remote or file URL of a `.json` animation. Scheme-less paths are bundle-relative. */
  sourceURL: string | undefined
  /** A remote or file URL of a `.lottie` (dotLottie) archive. */
  sourceDotLottieURI: string | undefined
  /**
   * Identifies the item a reused view shows. A change is a source change even when the source props
   * are equal: the view reloads the same source and starts fresh (see "Sources and list reuse").
   */
  recyclingKey: string | undefined

  /** Defaults to `'contain'`. */
  resizeMode: LottieResizeMode
  /** Defaults to `'AUTOMATIC'`. */
  renderMode: LottieRenderMode
  /** Folder of image assets referenced by the animation (Android assets folder; iOS bundle subdirectory). */
  imageAssetsFolder: string | undefined

  /**
   * Normalized progress of the whole composition, from 0 to 1. Defaults to 0. The wrapper sends only
   * finite values in [0, 1]. A change seeks there: with `autoPlay` `false` it ends a run in flight
   * silently and clears `pendingStart` (see "Seek"); with `autoPlay` it requests a start from there.
   * "Change" compares this prop with its value at the previous `afterUpdate()`, never with the
   * current frame; `reset()` and playback do not change it.
   */
  progress: number
  /** Playback speed multiplier. Defaults to 1. Ignored while `duration` is set. */
  speed: number
  /**
   * Length of one run of the whole composition, in milliseconds. `undefined` means use `speed`.
   * The wrapper sends only finite values greater than 0. When set, the effective speed is
   * `compositionDurationMs / duration` for every source kind, and `speed` is ignored.
   * `compositionDurationMs` is the real composition length, which already accounts for `ip`/`op`:
   * iOS `animation.duration * 1000` (lottie-ios gives seconds), Android `composition.duration`
   * (lottie-android gives milliseconds). Apply it with the other composition-dependent props, so a
   * newly loaded composition and a changed `duration` both recompute it.
   */
  duration: number | undefined
  /** Defaults to `true`. */
  loop: boolean
  /**
   * Defaults to `false`. Requests a start (through the one start path) from `progress`, or from 0
   * when `progress >= 1`, only when: a composition finishes loading while `autoPlay` is `true`;
   * `autoPlay` changes from `false` to `true`; or `progress` changes while `autoPlay` is `true`.
   * Other commits and window entry do not restart a run that ended, was paused or was reset.
   * `true -> false` does not stop playback. A start that is not dropped for a pending explicit start
   * replaces the run in flight without `onAnimationFinish`, as a seek does. This also holds while
   * the start waits for a window: the run in flight (also one suspended by window exit) ends at
   * once, so it does not continue on window entry, `pause()` and `reset()` send nothing for it, and
   * `resume()` is not ignored.
   */
  autoPlay: boolean

  /** Android only. Defaults to `false`. */
  enableMergePathsAndroidForKitKatAndAbove: boolean
  /** Android only. Defaults to `false`. */
  applyOpacityToLayersAndroid: boolean
  /** Android only. Defaults to `false`. */
  enableSafeModeAndroid: boolean
  /**
   * Android only. `true` uses a hardware view layer. `false` keeps the default (no view layer), as
   * v7 did when the prop was absent; use `renderMode: 'SOFTWARE'` for software rendering. Defaults
   * to `false`.
   */
  hardwareAccelerationAndroid: boolean
  /** Caches parsed compositions by source (see "Composition cache" above). Defaults to `true`. */
  cacheComposition: boolean

  /**
   * Color overrides. An empty array clears all previously applied overrides. iOS skips an entry
   * whose keypath contains a line break and reports it through `onAnimationFailure`: lottie-ios
   * could not remove its provider again (ADR 0017).
   */
  colorFilters: LottieColorFilter[]
  /** Android text replacements. An empty array clears them. */
  textFiltersAndroid: LottieTextFilterAndroid[]
  /** iOS text replacements. An empty array clears them. */
  textFiltersIOS: LottieTextFilterIOS[]

  /** Called once per playback run when it ends. `isCancelled` is `true` when it was interrupted. */
  onAnimationFinish: ((isCancelled: boolean) => void) | undefined
  /** Called when a source or a color filter cannot be loaded or applied. */
  onAnimationFailure: ((error: string) => void) | undefined
  /** Called each time a composition finishes loading and is shown, after the composition-dependent props apply. */
  onAnimationLoaded: (() => void) | undefined

  /**
   * Plays the animation through the one start path, so it waits for a window and a composition.
   * A custom range needs both frames; when either is `undefined` the whole composition plays from
   * the current frame (iOS `play(completion:)`; Android restores the full min and max frames, then
   * `resumeAnimation()`), with the sign of `effectiveSpeed`.
   * With a range, the range sets the direction and the sign of `speed` is ignored.
   * `startFrame > endFrame` plays backwards on both platforms:
   * - iOS: `play(fromFrame:toFrame:loopMode:completion:)` with the frames clamped to the
   *   composition (see "Range frames") and `animationSpeed = |effectiveSpeed|`.
   * - Android: `setMinAndMaxFrame(min, max)` (it throws when min > max), applied speed
   *   `-|effectiveSpeed|` when reversed and `+|effectiveSpeed|` otherwise, then `playAnimation()`.
   * The stored `speed` never changes. Later `speed`/`duration` changes keep the run's direction.
   */
  play(startFrame?: number, endFrame?: number): void
  /**
   * Stops playback, seeks to the first frame of the whole composition (not of a stored range) and
   * clears `pendingStart`. Keeps the stored range for `resume()`. Emits `onAnimationFinish(true)`
   * when a run was in flight.
   */
  reset(): void
  /** Pauses at the current frame and clears `pendingStart`. Emits `onAnimationFinish(true)` when a run was in flight. */
  pause(): void
  /**
   * Continues from the current frame through the one start path, with the stored range and direction
   * of a prior `play(start, end)` (see "Stored range"). Does nothing while a run is in flight. Keeps a
   * pending explicit start unchanged.
   */
  resume(): void
}
