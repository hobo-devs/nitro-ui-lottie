// Pure helpers for `LottieView`. They have no runtime imports from the renderer or the native view,
// so unit tests can load them. Not exported from the package.
import type { NativeLottieView } from './specs/NativeLottieView.nitro'
import type { LottieSource, LottieViewProps } from './types'

type SourcePropName = 'sourceName' | 'sourceJson' | 'sourceURL' | 'sourceDotLottieURI'
export type NativeSource = { [Name in SourcePropName]?: NativeLottieView[Name] }

/** Serialized animation objects. List rows often share one imported object, so it is serialized once. */
const serializedAnimations = new WeakMap<object, string>()

/**
 * Whether the URI's path ends in `.lottie`, ignoring case. Only the path counts: v7's substring test
 * also matched host names such as `assets5.lottiefiles.com` and query values. String parsing, not
 * `URL`, because scheme-less bundle paths such as `a.lottie` are not valid URLs.
 */
export function isDotLottieURI(uri: string): boolean {
  const end = uri.search(/[?#]/)
  const withoutQuery = end === -1 ? uri : uri.slice(0, end)
  const path = withoutQuery.replace(/^[a-z][a-z\d+.-]*:\/\/[^/]*/i, '')
  return path.toLowerCase().endsWith('.lottie')
}

/**
 * v7/v8 source parsing. A `{ uri }` whose path ends in `.lottie` is treated as dotLottie. Animation
 * objects are serialized once per object, because this runs on the UI thread, also while a list
 * binds cells.
 */
export function parseSource(source: LottieSource): NativeSource {
  if (typeof source === 'string') return { sourceName: source }
  if ('uri' in source) {
    return isDotLottieURI(source.uri) ? { sourceDotLottieURI: source.uri } : { sourceURL: source.uri }
  }
  let json = serializedAnimations.get(source)
  if (json === undefined) {
    json = JSON.stringify(source)
    serializedAnimations.set(source, json)
  }
  return { sourceJson: json }
}

/** Clamps `progress` to 0...1. A value that is not finite (`NaN`, `±Infinity`) gives 0. */
export function clampProgress(progress: number): number {
  return Number.isFinite(progress) ? Math.min(Math.max(progress, 0), 1) : 0
}

type Callbacks = Pick<LottieViewProps, 'onAnimationFinish' | 'onAnimationFailure' | 'onAnimationLoaded'>

/**
 * Stable callbacks that the native view calls synchronously when an event happens (ADR 0014).
 *
 * When the native view is created, the renderer applies props, and native code can fire events,
 * in React's render phase, before refs attach. Until `attach()` runs from a layout effect (after
 * the refs are set, in the same main-thread turn), events are queued. After it, they go straight
 * to the latest user callbacks. `detach()` queues again, for a native view created later.
 */
export class NativeEvents {
  latest: Callbacks = {}
  private queue: (() => void)[] | undefined = []

  attach(): void {
    const queued = this.queue
    this.queue = undefined
    if (queued !== undefined) for (const event of queued) event()
  }

  detach(): void {
    this.queue = []
  }

  private deliver(event: () => void): void {
    if (this.queue !== undefined) this.queue.push(event)
    else event()
  }

  readonly onAnimationFinish = (isCancelled: boolean): void => {
    this.deliver(() => this.latest.onAnimationFinish?.(isCancelled))
  }

  readonly onAnimationFailure = (error: string): void => {
    this.deliver(() => this.latest.onAnimationFailure?.(error))
  }

  readonly onAnimationLoaded = (): void => {
    this.deliver(() => this.latest.onAnimationLoaded?.())
  }
}
