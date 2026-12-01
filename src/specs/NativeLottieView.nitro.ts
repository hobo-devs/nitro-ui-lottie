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

  /** Defaults to `'contain'`. */
  resizeMode: LottieResizeMode
  /** Defaults to `'AUTOMATIC'`. */
  renderMode: LottieRenderMode
  /** Folder of image assets referenced by the animation (Android assets folder; iOS bundle subdirectory). */
  imageAssetsFolder: string | undefined

  /** Normalized progress from 0 to 1. Defaults to 0. */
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
  /** Starts playback once the animation is loaded. `true -> false` does not stop playback. Defaults to `false`. */
  autoPlay: boolean

  /** Android only. Defaults to `false`. */
  enableMergePathsAndroidForKitKatAndAbove: boolean
  /** Android only. Defaults to `false`. */
  applyOpacityToLayersAndroid: boolean
  /** Android only. Defaults to `false`. */
  enableSafeModeAndroid: boolean
  /** Android only. `true` uses a hardware layer, `false` a software layer. Defaults to `false`. */
  hardwareAccelerationAndroid: boolean
  /** Caches parsed compositions by source. Defaults to `true`. */
  cacheComposition: boolean

  /** Color overrides. An empty array clears all previously applied overrides. */
  colorFilters: LottieColorFilter[]
  /** Android text replacements. An empty array clears them. */
  textFiltersAndroid: LottieTextFilterAndroid[]
  /** iOS text replacements. An empty array clears them. */
  textFiltersIOS: LottieTextFilterIOS[]

  /** Called once per playback run when it ends. `isCancelled` is `true` when it was interrupted. */
  onAnimationFinish: ((isCancelled: boolean) => void) | undefined
  /** Called when a source or a color filter cannot be loaded or applied. */
  onAnimationFailure: ((error: string) => void) | undefined
  /** Called each time a composition finishes loading. */
  onAnimationLoaded: (() => void) | undefined

  /**
   * Plays the animation. A custom range needs both frames; when either is `undefined` the whole
   * composition plays. `startFrame > endFrame` plays backwards. Deferred until the view is in a window.
   */
  play(startFrame?: number, endFrame?: number): void
  /** Stops playback and seeks to the start. Emits `onAnimationFinish(true)` when a run was in flight. */
  reset(): void
  /** Pauses at the current frame. Emits `onAnimationFinish(true)` when a run was in flight. */
  pause(): void
  /** Resumes from the current frame, keeping any range from a prior `play(start, end)`. */
  resume(): void
}
