import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/LottieDebug'

/** Counters of the Lottie views in this process (ADR 0018). All zeros when `isEnabled` is `false`. */
export interface LottieDebugStats {
  /** Views that native code still holds. Lags behind unmounts until the garbage collector runs. */
  viewsAlive: number
  /** Alive views in a window (iOS `window != nil`, Android `isAttachedToWindow`). */
  viewsInWindow: number
  /** Views in a window, not hidden, with some part inside the window bounds. */
  viewsVisible: number
  /** Views whose Lottie animation is running. */
  viewsPlaying: number
  /** Views whose Lottie animation is running while the view is not visible. */
  viewsPlayingNotVisible: number
  /** Loads that ran on the main thread inside `afterUpdate()` and were not a cache hit. */
  mainThreadLoads: number
  /** Total time of `mainThreadLoads`, in milliseconds. */
  mainThreadLoadMs: number
  /** Loads that finish later, off the main thread. */
  backgroundLoads: number
  /** Loads served synchronously from the composition cache. */
  cacheHits: number
  /** Compositions applied to a view (one `onAnimationLoaded` each). */
  compositionsShown: number
  /** `onAnimationFailure` events sent. */
  failures: number
  /** Loads still in flight when the source changed. */
  loadsAbandoned: number
  /** Load results that arrived for an old source and were dropped by the generation guard. */
  staleResultsDropped: number
}

/** Debug-only counters for tests and the example app's performance screens (ADR 0018). */
@iOS({ language: 'swift', implementation: { className: 'HybridLottieDebug' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridLottieDebug' } })
export declare class LottieDebug extends HybridObject {
  public constructor()
  /** `true` in debug builds only. */
  readonly isEnabled: boolean
  getStats(): LottieDebugStats
  /** Sets the load counters to zero. The view counts are not counters and stay. */
  resetCounters(): void
}
