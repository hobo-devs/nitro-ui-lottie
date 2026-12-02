import type { ColorValue, SharedViewProps } from 'nitro-ui-renderer'

/**
 * Serialized animation as generated from After Effects.
 */
export interface AnimationObject {
  v: string
  fr: number
  ip: number
  op: number
  w: number
  h: number
  nm?: string
  ddd?: number
  assets: unknown[]
  layers: unknown[]
  markers?: unknown[]
}

export type ColorFilter = {
  keypath: string
  /** Any color the renderer's `processColor` accepts: `0xRRGGBBAA` numbers or CSS color strings. */
  color: ColorValue
}

export type TextFilterIOS = {
  keypath: string
  text: string
}

/** `find` is the whole text of a text layer, not a part of it. */
export type TextFilterAndroid = {
  find: string
  replace: string
}

/**
 * The animation source:
 * - an animation object, e.g. `import animation from './animation.json'`
 * - `{ uri }`: a remote or file URL; a URI whose path ends in `.lottie` (ignoring case, the query
 *   and the fragment) is loaded as dotLottie
 * - a string: the name of an animation bundled with the native app
 *   (iOS main bundle, Android `assets/`)
 */
export type LottieSource = string | AnimationObject | { uri: string }

/**
 * Properties of the LottieView component. Layout, style and gestures come from the
 * renderer's shared view props (`layout`, `style`, `gestureRecognizers`, ...).
 */
export interface LottieViewProps extends Omit<SharedViewProps, 'children'> {
  /** The source of the animation. */
  source: LottieSource

  /**
   * Identifies the item this view shows, for example the row's item id. Pass it in rows of a
   * native `List`. The list reuses a cell for another item without unmounting the `LottieView`;
   * when the new item has the same `source`, `progress` and `autoPlay`, nothing changes and the
   * view keeps the old item's frame, run and finish event. A new `recyclingKey` makes the view
   * start fresh: it ends the old run without `onAnimationFinish`, loads the source again, calls
   * `onAnimationLoaded` and, with `autoPlay`, plays from `progress`. The reload is synchronous
   * and cheap when the composition is cached (`cacheComposition`, the default). Without a cache
   * hit the source is parsed or fetched again and the view is empty until it loads.
   */
  recyclingKey?: string

  /**
   * A number between 0 and 1 representing the normalized progress of the animation.
   * Updating it moves the animation to that progress. Defaults to 0. Values outside 0 to 1 are
   * clamped, and `NaN` and infinite values are treated as 0.
   */
  progress?: number

  /** The playback speed. Defaults to 1. */
  speed?: number

  /**
   * How long one run of the whole animation takes, in ms. Takes precedence over `speed` when set.
   * Works for every source kind. `0`, negative and non-finite values are ignored.
   */
  duration?: number

  /** Whether the animation loops. Defaults to `true`. */
  loop?: boolean

  /** How the animation is resized to fit the view. Defaults to `'contain'`. */
  resizeMode?: 'cover' | 'contain' | 'center'

  /** Which Lottie renderer to use. Defaults to `'AUTOMATIC'`. */
  renderMode?: 'AUTOMATIC' | 'HARDWARE' | 'SOFTWARE'

  /** Starts the animation once it is loaded. Defaults to `false`. */
  autoPlay?: boolean

  /** Called when a playback run ends. Not called while `loop` is `true`, except on cancel. */
  onAnimationFinish?: (isCancelled: boolean) => void

  /** Called when the animation fails to load. */
  onAnimationFailure?: (error: string) => void

  /** Called when the animation has been loaded. */
  onAnimationLoaded?: () => void

  /** Layers whose color is overridden. */
  colorFilters?: ColorFilter[]

  // Android props

  /** Enables merge paths. @platform android */
  enableMergePathsAndroidForKitKatAndAbove?: boolean

  /** Applies opacity to layers instead of shapes. @platform android */
  applyOpacityToLayersAndroid?: boolean

  /** Wraps the draw call in a try/catch. @platform android */
  enableSafeModeAndroid?: boolean

  /** Caches compositions by source. Defaults to `true`. */
  cacheComposition?: boolean

  /**
   * Text replacements. `find` must equal the whole text of a text layer (case-sensitive); every
   * layer with exactly that text shows `replace`. A part of a layer's text does not match.
   * @platform android
   */
  textFiltersAndroid?: TextFilterAndroid[]

  /** Folder containing the image assets the animation references. */
  imageAssetsFolder?: string

  /**
   * Uses a hardware layer. Use only when the view size matches the composition size.
   * @platform android
   */
  hardwareAccelerationAndroid?: boolean

  // iOS props

  /** Text layers to replace, by keypath. @platform ios */
  textFiltersIOS?: TextFilterIOS[]
}

/** The imperative API, reached through a `ref` on {@link LottieView}. */
export interface LottieViewRef {
  /**
   * Plays the animation. Pass both frames to play a range; `startFrame > endFrame` plays backwards.
   * Without a range, the whole composition plays.
   */
  play(startFrame?: number, endFrame?: number): void
  /** Stops and seeks to the start. */
  reset(): void
  /** Pauses at the current frame. */
  pause(): void
  /** Resumes from the current frame. */
  resume(): void
}
