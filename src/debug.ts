import { LottieDebug, type LottieDebugStats } from './specs/LottieDebug.nitro'

let debug: LottieDebug | undefined

function instance(): LottieDebug {
  debug ??= new LottieDebug()
  return debug
}

/**
 * Debug-only counters of every Lottie view in the app (ADR 0018), for tests and profiling screens.
 * Returns `undefined` in release builds. Do not build app behavior on these numbers.
 */
export function getLottieDebugStats(): LottieDebugStats | undefined {
  const lottieDebug = instance()
  return lottieDebug.isEnabled ? lottieDebug.getStats() : undefined
}

/** Sets the load counters of {@link getLottieDebugStats} to zero. Does nothing in release builds. */
export function resetLottieDebugCounters(): void {
  instance().resetCounters()
}

export type { LottieDebugStats }
