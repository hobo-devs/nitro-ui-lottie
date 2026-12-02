import { PerfHud } from './PerfHud.nitro'

export { PerfHud }
export type { FrameStats, HudSample, RecordingStats } from './PerfHud.nitro'

/** The shared HUD instance. */
export const perfHud = new PerfHud()
