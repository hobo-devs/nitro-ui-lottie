import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { perfHud, type HudSample, type RecordingStats } from 'app-perfhud'
import { Platform } from 'nitro-ui-core'
import { getLottieDebugStats, resetLottieDebugCounters, type LottieDebugStats } from 'nitro-ui-lottie'
import { Text as RendererText, View } from 'nitro-ui-renderer'
import { Button, useTheme } from '../ui'

export const platformName = Platform.OS === 'ios' ? 'iOS' : 'Android'

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Sorted-copy percentile of a list of numbers. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.round((sorted.length - 1) * p))]!
}

export function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length
}

export const ms = (value: number) => `${value.toFixed(value < 10 ? 2 : 1)} ms`
export const mb = (value: number) => `${value.toFixed(1)} MB`

/** Starts the native monitor while mounted and samples it, with the Lottie counters, twice a second. */
export function useHudSample(): { hud: HudSample | undefined; lottie: LottieDebugStats | undefined } {
  const [state, setState] = useState<{ hud: HudSample | undefined; lottie: LottieDebugStats | undefined }>({ hud: undefined, lottie: undefined })
  useEffect(() => {
    perfHud.start()
    const timer = setInterval(() => {
      setState({ hud: perfHud.sample(), lottie: getLottieDebugStats() })
    }, 500)
    return () => {
      clearInterval(timer)
      perfHud.stop()
    }
  }, [])
  return state
}

/** The live HUD: native FPS, dropped frames, main-thread busy time, memory and Lottie view counts. */
export function Hud() {
  const theme = useTheme()
  const { hud, lottie } = useHudSample()
  const frames = hud?.frames
  const fpsColor = frames === undefined ? theme.text : frames.fps >= frames.refreshRate * 0.9 ? theme.good : frames.fps >= frames.refreshRate * 0.6 ? theme.warn : theme.bad
  const cell = (name: string, value: string, color?: string) => (
    <View layout={{ alignItems: 'center', minWidth: 52, marginHorizontal: 2 }}>
      <RendererText color={color ?? '#ffffff'} fontSize={15} fontWeight="bold">{value}</RendererText>
      <RendererText color="#c7c7cc" fontSize={10}>{name}</RendererText>
    </View>
  )
  return (
    <View
      layout={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', paddingVertical: 6, paddingHorizontal: 4, marginHorizontal: 12, marginTop: 8 }}
      style={{ background: 'rgba(20, 20, 24, 0.92)', cornerRadius: 12 }}
    >
      {cell('FPS', frames === undefined ? '–' : frames.fps.toFixed(0), fpsColor)}
      {cell('dropped/s', frames === undefined ? '–' : String(frames.droppedFrames), frames !== undefined && frames.droppedFrames > 0 ? '#ffb340' : undefined)}
      {cell('p95 ms', frames === undefined ? '–' : frames.p95FrameMs.toFixed(1))}
      {cell('busy %', frames === undefined ? '–' : frames.mainThreadBusyPercent.toFixed(0))}
      {cell('MB', hud === undefined ? '–' : hud.memoryMB.toFixed(0))}
      {cell('alive', lottie === undefined ? '–' : String(lottie.viewsAlive))}
      {cell('visible', lottie === undefined ? '–' : String(lottie.viewsVisible))}
      {cell('playing', lottie === undefined ? '–' : String(lottie.viewsPlaying))}
      {cell('hidden ▶', lottie === undefined ? '–' : String(lottie.viewsPlayingNotVisible), lottie !== undefined && lottie.viewsPlayingNotVisible > 0 ? '#ff6369' : undefined)}
    </View>
  )
}

export type ResultRow = { name: string; value: string; verdict?: 'good' | 'bad' }
export type RunResult = { title: string; rows: ResultRow[] }

/** Frame rows shared by every summary. */
export function frameRows(recording: RecordingStats): ResultRow[] {
  const frames = recording.frames
  return [
    { name: 'Duration', value: `${(frames.durationMs / 1000).toFixed(1)} s @ ${frames.refreshRate.toFixed(0)} Hz` },
    { name: 'Average FPS', value: frames.fps.toFixed(1) },
    { name: 'Dropped frames', value: String(frames.droppedFrames) },
    { name: 'Frame p50 / p95 / max', value: `${frames.p50FrameMs.toFixed(1)} / ${frames.p95FrameMs.toFixed(1)} / ${frames.maxFrameMs.toFixed(1)} ms` },
    { name: 'Main thread busy', value: `${frames.mainThreadBusyPercent.toFixed(0)}%` },
    { name: 'Memory start → end', value: `${mb(recording.memoryStartMB)} → ${mb(recording.memoryEndMB)} (${recording.memoryEndMB >= recording.memoryStartMB ? '+' : ''}${(recording.memoryEndMB - recording.memoryStartMB).toFixed(1)})` },
  ]
}

export function lottieRows(stats: LottieDebugStats | undefined): ResultRow[] {
  if (stats === undefined) return [{ name: 'Lottie counters', value: 'off (release build)' }]
  return [
    { name: 'Loads: main thread / background / cache hit', value: `${stats.mainThreadLoads} / ${stats.backgroundLoads} / ${stats.cacheHits}` },
    { name: 'Main-thread load time', value: ms(stats.mainThreadLoadMs) },
    { name: 'Compositions shown', value: String(stats.compositionsShown) },
    { name: 'Loads abandoned / stale dropped', value: `${stats.loadsAbandoned} / ${stats.staleResultsDropped}` },
  ]
}

/** Logs one JSON line per result, for the baseline table (ADR 0019). */
export function logResult(test: string, result: RunResult, extra: Record<string, unknown> = {}) {
  const values = Object.fromEntries(result.rows.map((row) => [row.name, row.value]))
  console.log(`[perf-result] ${JSON.stringify({ test, platform: Platform.OS, title: result.title, ...values, ...extra })}`)
}

/** Records frames natively for `durationMs`. */
export async function recordFor(durationMs: number): Promise<RecordingStats> {
  perfHud.startRecording()
  await wait(durationMs)
  return perfHud.stopRecording()
}

/** One line of a sweep: fps, dropped frames, p95 and busy time. */
export function sweepValue(recording: RecordingStats): string {
  const frames = recording.frames
  return `${frames.fps.toFixed(1)} fps · ${frames.droppedFrames} drop · p95 ${frames.p95FrameMs.toFixed(1)} · busy ${frames.mainThreadBusyPercent.toFixed(0)}%`
}

/** Waits for the next frame. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

/**
 * Runs a scenario once: resets the Lottie counters, records frames natively for its length, and
 * hands the recording to `summarize`.
 */
export function useRun(test: string, scenario: {
  start: () => void | Promise<void>
  durationMs: number
  stop?: () => void | Promise<void>
  /** Runs after the recording stops and before `summarize`, for checks that need time to settle. */
  afterRecording?: () => void | Promise<void>
  summarize: (recording: RecordingStats, lottie: LottieDebugStats | undefined) => RunResult
}) {
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RunResult | undefined>(undefined)
  const latest = useRef(scenario)
  latest.current = scenario
  const run = useCallback(async () => {
    setRunning(true)
    setResult(undefined)
    const current = latest.current
    resetLottieDebugCounters()
    perfHud.startRecording()
    await current.start()
    await wait(current.durationMs)
    await current.stop?.()
    const recording = perfHud.stopRecording()
    const lottie = getLottieDebugStats()
    await current.afterRecording?.()
    const next = latest.current.summarize(recording, lottie)
    logResult(test, next)
    setResult(next)
    setRunning(false)
  }, [test])
  return { run, running, result, setResult }
}

/** The screenshot-friendly summary of a run. */
export function ResultCard({ test, result }: { test: string; result: RunResult }) {
  const theme = useTheme()
  return (
    <View layout={{ marginHorizontal: 12, marginTop: 8, padding: 12 }} style={{ background: theme.card, cornerRadius: 12, borderColor: theme.separator }}>
      <RendererText color={theme.text} fontSize={17} fontWeight="bold">{`${test} · ${platformName}`}</RendererText>
      <RendererText color={theme.secondary} fontSize={13} layout={{ marginBottom: 6 }}>{result.title}</RendererText>
      {result.rows.map((row) => (
        <View key={row.name} layout={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 }}>
          <RendererText color={theme.secondary} fontSize={13} layout={{ flexShrink: 1, marginRight: 8 }}>{row.name}</RendererText>
          <RendererText
            color={row.verdict === 'bad' ? theme.bad : row.verdict === 'good' ? theme.good : theme.text}
            fontSize={13}
            fontWeight="semibold"
          >
            {row.value}
          </RendererText>
        </View>
      ))}
    </View>
  )
}

/** Run button, a short description and the summary. */
export function RunPanel({ test, description, running, result, onRun, children }: {
  test: string
  description: string
  running: boolean
  result: RunResult | undefined
  onRun: () => void
  children?: ReactNode
}) {
  const theme = useTheme()
  return (
    <View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginTop: 8, flexWrap: 'wrap' }}>
        <Button kind="primary" title={running ? 'Running…' : 'Run'} disabled={running} onPress={onRun} />
        {children}
      </View>
      <RendererText color={theme.secondary} fontSize={12} layout={{ marginHorizontal: 16, marginTop: 4 }}>{description}</RendererText>
      {result !== undefined && !running && <ResultCard test={test} result={result} />}
    </View>
  )
}

export const verdict = (ok: boolean): 'good' | 'bad' => (ok ? 'good' : 'bad')
