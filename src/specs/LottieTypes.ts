// Nitrogen requires named type aliases for string unions; inline unions are rejected.
// The names carry a `Lottie` prefix so the generated Swift/Kotlin/C++ types do not collide
// with lottie-ios / lottie-android (`RenderMode`) or the renderer's image `ResizeMode`.

/** How the animation is scaled into the view's bounds. */
export type LottieResizeMode = 'cover' | 'contain' | 'center'

/** Which Lottie renderer to use. Android maps it to its `RenderMode`, iOS to its rendering engine. */
export type LottieRenderMode = 'AUTOMATIC' | 'HARDWARE' | 'SOFTWARE'

/** A color override applied to every layer below `keypath`. */
export interface LottieColorFilter {
  keypath: string
  /**
   * An unsigned 32-bit `0xRRGGBBAA` sRGB color, as returned by the renderer's `processColor`.
   * `NaN` means JavaScript could not resolve the color; native reports it through
   * `onAnimationFailure` and skips the entry.
   */
  color: number
}

/** Replaces the text of the text layer at `keypath` (iOS). */
export interface LottieTextFilterIOS {
  keypath: string
  text: string
}

/**
 * Replaces the text of every text layer whose whole text is exactly `find` (case-sensitive) with
 * `replace` (Android). A part of a layer's text does not match. This is lottie-android's
 * `TextDelegate.setText(find, replace)`, which looks up the layer's whole text in a map; v8 behaves
 * the same.
 */
export interface LottieTextFilterAndroid {
  find: string
  replace: string
}
