import type { AnimationObject, LottieSource } from 'nitro-ui-lottie'
import dynamicTextJson from './animations/DynamicText.json'
import logoJson from './animations/LottieLogo1.json'
import watermelonJson from './animations/Watermelon.json'

export const logo = logoJson as AnimationObject
export const watermelon = watermelonJson as AnimationObject
export const dynamicText = dynamicTextJson as AnimationObject

const remoteBase = 'https://raw.githubusercontent.com/lottie-react-native/lottie-react-native/master/example/animations'
export const remoteJsonURL = `${remoteBase}/Watermelon.json`
export const remoteDotLottieURL = `${remoteBase}/animation_lkekfrcl.lottie`
export const brokenURL = `${remoteBase}/does-not-exist.json`

export type SourceOption = { id: string; label: string; source: LottieSource; note: string }

/**
 * `bundled_watermelon` is in the iOS app bundle (`ios/NitroUI/`) and in Android `assets/`.
 * `bundled_star.lottie` is a scheme-less URL, which is bundle-relative on iOS and an asset on Android.
 */
export const sourceOptions: readonly SourceOption[] = [
  { id: 'json', label: 'JSON', source: logo, note: 'Imported LottieLogo1.json' },
  { id: 'text', label: 'Text', source: dynamicText, note: 'Imported DynamicText.json (text filters)' },
  { id: 'name', label: 'Name', source: 'bundled_watermelon', note: "Bundled name 'bundled_watermelon'" },
  { id: 'url', label: 'URL', source: { uri: remoteJsonURL }, note: 'Remote JSON URL' },
  { id: 'lottie', label: '.lottie', source: { uri: remoteDotLottieURL }, note: 'Remote dotLottie URL' },
  { id: 'local-lottie', label: 'Local .lottie', source: { uri: 'bundled_star.lottie' }, note: 'Bundle-relative dotLottie path' },
  { id: 'broken', label: 'Broken', source: { uri: brokenURL }, note: 'A URL that returns HTTP 404' },
]
