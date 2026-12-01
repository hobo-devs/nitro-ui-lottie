import { useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react'
import { processColor, registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { LottieColorFilter } from './specs/LottieTypes'
import { NativeLottieView } from './specs/NativeLottieView.nitro'
import type { ColorFilter, LottieSource, LottieViewProps, LottieViewRef } from './types'

type NativeMethodName = 'play' | 'reset' | 'pause' | 'resume'
/** Every prop declared by the spec. Adding one to the spec without a setter below fails typechecking. */
type NativePropName = Exclude<keyof NativeLottieView, keyof View | NativeMethodName>
type NativeLottieProps = SharedViewProps & { [Name in NativePropName]?: NativeLottieView[Name] }

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    NitroLottieView: { view: NativeLottieView; props: NativeLottieProps }
  }
}

const nativePropSetters: {
  [Name in NativePropName]-?: (
    view: NativeLottieView,
    value: NativeLottieProps[Name],
    previousValue?: NativeLottieProps[Name],
  ) => void
} = {
  sourceName: (view, value) => { view.sourceName = value },
  sourceJson: (view, value) => { view.sourceJson = value },
  sourceURL: (view, value) => { view.sourceURL = value },
  sourceDotLottieURI: (view, value) => { view.sourceDotLottieURI = value },
  resizeMode: (view, value) => { view.resizeMode = value ?? 'contain' },
  renderMode: (view, value) => { view.renderMode = value ?? 'AUTOMATIC' },
  imageAssetsFolder: (view, value) => { view.imageAssetsFolder = value },
  progress: (view, value) => { view.progress = value ?? 0 },
  speed: (view, value) => { view.speed = value ?? 1 },
  loop: (view, value) => { view.loop = value ?? true },
  autoPlay: (view, value) => { view.autoPlay = value ?? false },
  enableMergePathsAndroidForKitKatAndAbove: (view, value) => { view.enableMergePathsAndroidForKitKatAndAbove = value ?? false },
  applyOpacityToLayersAndroid: (view, value) => { view.applyOpacityToLayersAndroid = value ?? false },
  enableSafeModeAndroid: (view, value) => { view.enableSafeModeAndroid = value ?? false },
  hardwareAccelerationAndroid: (view, value) => { view.hardwareAccelerationAndroid = value ?? false },
  cacheComposition: (view, value) => { view.cacheComposition = value ?? true },
  // The renderer compares array props by element identity, so inline arrays of objects would
  // re-apply on every commit. Compare by value here instead.
  colorFilters: (view, value, previous) => {
    if (sameEntries(value, previous, (a, b) => a.keypath === b.keypath && Object.is(a.color, b.color))) return
    view.colorFilters = value ?? []
  },
  textFiltersAndroid: (view, value, previous) => {
    if (sameEntries(value, previous, (a, b) => a.find === b.find && a.replace === b.replace)) return
    view.textFiltersAndroid = value ?? []
  },
  textFiltersIOS: (view, value, previous) => {
    if (sameEntries(value, previous, (a, b) => a.keypath === b.keypath && a.text === b.text)) return
    view.textFiltersIOS = value ?? []
  },
  onAnimationFinish: (view, value) => { view.onAnimationFinish = value },
  onAnimationFailure: (view, value) => { view.onAnimationFailure = value },
  onAnimationLoaded: (view, value) => { view.onAnimationLoaded = value },
}

function sameEntries<T>(
  values: readonly T[] | undefined,
  previous: readonly T[] | undefined,
  equal: (a: T, b: T) => boolean,
): boolean {
  if (values === undefined || previous === undefined) return values === previous
  if (values.length !== previous.length) return false
  return values.every((value, index) => {
    const other = previous[index]
    return other !== undefined && equal(value, other)
  })
}

const NativeLottieViewHost = registerView('NitroLottieView', () => new NativeLottieView(), {
  ...viewPropsSetters,
  ...nativePropSetters,
})

type NativeSource = Pick<NativeLottieProps, 'sourceName' | 'sourceJson' | 'sourceURL' | 'sourceDotLottieURI'>

/**
 * v7/v8 source parsing. A `{ uri }` containing `.lottie` is treated as dotLottie (a substring test,
 * kept from v7). Animation objects are serialized once per source identity, because this runs on the
 * UI thread.
 */
function parseSource(source: LottieSource): NativeSource {
  if (typeof source === 'string') return { sourceName: source }
  if ('uri' in source) {
    return source.uri.includes('.lottie') ? { sourceDotLottieURI: source.uri } : { sourceURL: source.uri }
  }
  return { sourceJson: JSON.stringify(source) }
}

/** `NaN` tells native that JavaScript could not resolve the color, so it reports the entry. */
const UNRESOLVED_COLOR = Number.NaN

function processColorFilters(filters: ColorFilter[]): LottieColorFilter[] {
  return filters.map(({ keypath, color }) => {
    try {
      return { keypath: keypath, color: processColor(color) }
    } catch {
      if (__DEV__) {
        console.warn(`nitro-ui-lottie: could not resolve colorFilters color ${JSON.stringify(color)} for keypath "${keypath}".`)
      }
      return { keypath: keypath, color: UNRESOLVED_COLOR }
    }
  })
}

const noFilters: never[] = []

/** Renders a Lottie animation with lottie-ios / lottie-android. */
export function LottieView({
  ref,
  source,
  progress = 0,
  speed = 1,
  duration,
  loop = true,
  resizeMode = 'contain',
  renderMode = 'AUTOMATIC',
  autoPlay = false,
  colorFilters = noFilters,
  textFiltersAndroid = noFilters,
  textFiltersIOS = noFilters,
  enableMergePathsAndroidForKitKatAndAbove = false,
  applyOpacityToLayersAndroid = false,
  enableSafeModeAndroid = false,
  cacheComposition = true,
  imageAssetsFolder,
  hardwareAccelerationAndroid = false,
  onAnimationFinish,
  onAnimationFailure,
  onAnimationLoaded,
  ...viewProps
}: LottieViewProps & { ref?: Ref<LottieViewRef> }) {
  const nativeRef = useRef<NativeLottieView>(null)

  useImperativeHandle(ref, () => ({
    play: (startFrame?: number, endFrame?: number) => { nativeRef.current?.play(startFrame, endFrame) },
    reset: () => { nativeRef.current?.reset() },
    pause: () => { nativeRef.current?.pause() },
    resume: () => { nativeRef.current?.resume() },
  }), [])

  // Native holds these JS functions. Clear them on unmount so a callback that captures the view
  // cannot keep it alive (the renderer does not dispose deleted views).
  useLayoutEffect(() => {
    const view = nativeRef.current
    if (view === null) return
    view.onAnimationFinish = onAnimationFinish
    view.onAnimationFailure = onAnimationFailure
    view.onAnimationLoaded = onAnimationLoaded
    return () => {
      view.onAnimationFinish = undefined
      view.onAnimationFailure = undefined
      view.onAnimationLoaded = undefined
    }
  }, [onAnimationFinish, onAnimationFailure, onAnimationLoaded])

  const sources = useMemo(() => (source == null ? undefined : parseSource(source)), [source])
  const processedColorFilters = useMemo(() => processColorFilters(colorFilters), [colorFilters])

  if (source == null || sources === undefined) {
    console.warn('LottieView needs `source` parameter, provided value for source:', source)
    return null
  }

  // Kept from v7: `duration` only applies to animation objects and the speed is rounded.
  let effectiveSpeed = speed
  if (duration !== undefined && duration !== 0 && typeof source === 'object' && 'fr' in source && source.fr) {
    effectiveSpeed = Math.round(((source.op / source.fr) * 1000) / duration)
  }

  // Every prop is always passed so a prop going from set to unset resets native to the default.
  return (
    <NativeLottieViewHost
      ref={nativeRef}
      {...viewProps}
      sourceName={sources.sourceName}
      sourceJson={sources.sourceJson}
      sourceURL={sources.sourceURL}
      sourceDotLottieURI={sources.sourceDotLottieURI}
      resizeMode={resizeMode}
      renderMode={renderMode}
      imageAssetsFolder={imageAssetsFolder}
      progress={progress}
      speed={effectiveSpeed}
      loop={loop}
      autoPlay={autoPlay}
      enableMergePathsAndroidForKitKatAndAbove={enableMergePathsAndroidForKitKatAndAbove}
      applyOpacityToLayersAndroid={applyOpacityToLayersAndroid}
      enableSafeModeAndroid={enableSafeModeAndroid}
      hardwareAccelerationAndroid={hardwareAccelerationAndroid}
      cacheComposition={cacheComposition}
      colorFilters={processedColorFilters}
      textFiltersAndroid={textFiltersAndroid}
      textFiltersIOS={textFiltersIOS}
      onAnimationFinish={onAnimationFinish}
      onAnimationFailure={onAnimationFailure}
      onAnimationLoaded={onAnimationLoaded}
    />
  )
}
