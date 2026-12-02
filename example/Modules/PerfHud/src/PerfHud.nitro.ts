import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/PerfHud'

/** Frame and main-thread numbers over one window of time. */
export interface FrameStats {
  /** Length of the window, in milliseconds. */
  durationMs: number
  /** Display refresh rate, in frames per second. */
  refreshRate: number
  /** Frame callbacks that arrived in the window. */
  frames: number
  fps: number
  /** Refresh periods that had no frame callback because the main thread was late. */
  droppedFrames: number
  /** Frame intervals (time between two frame callbacks), in milliseconds. */
  p50FrameMs: number
  p95FrameMs: number
  maxFrameMs: number
  /** Time the main thread spent handling events and work, as a percentage of the window. */
  mainThreadBusyPercent: number
}

/** A live sample for the HUD. */
export interface HudSample {
  /** The last full second. */
  frames: FrameStats
  /** iOS `phys_footprint`, Android PSS, in MB. Android reads it off the main thread about once a second. */
  memoryMB: number
}

/** The result of one recording. */
export interface RecordingStats {
  frames: FrameStats
  memoryStartMB: number
  memoryEndMB: number
}

/**
 * Native frame, main-thread and memory metrics for the example app's performance screens.
 * iOS uses `CADisplayLink` and a main run loop observer; Android uses `Choreographer` and the main
 * `Looper`'s message logging. One native monitor is shared by every instance.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridPerfHud' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridPerfHud' } })
export declare class PerfHud extends HybridObject {
  public constructor()

  /** Starts the frame monitor. Calls nest: each start needs a stop. */
  start(): void
  stop(): void
  sample(): HudSample

  /** Starts a recording: keeps every frame interval until `stopRecording()`. */
  startRecording(): void
  stopRecording(): RecordingStats

  /** Reads the memory now. On Android this can take some milliseconds. */
  memoryMB(): number

  /**
   * Scrolls the largest visible native list (`UICollectionView`, `RecyclerView`) at a fixed speed in
   * points per second, measured by the frame clock. Returns `false` when there is no list.
   */
  startAutoScroll(pointsPerSecond: number): boolean
  /** Stops auto-scroll. Returns the distance scrolled, in points. */
  stopAutoScroll(): number
  /** Scrolls that list to its top without animation. Returns `false` when there is no list. */
  scrollListToTop(): boolean
  /** `true` while auto-scroll runs. It stops by itself at the end of the list. */
  readonly isAutoScrolling: boolean

  /**
   * The test plan of an unattended run: iOS reads the `-PerfAutoRun <plan>` launch argument, for a
   * phone that the device tools cannot drive (ADR 0019). `undefined` when not set, and always on
   * Android.
   */
  readonly autoRunPlan: string | undefined
}
