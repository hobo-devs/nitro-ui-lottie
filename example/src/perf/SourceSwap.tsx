import { useRef, useState } from 'react'
import { LottieView, type LottieSource } from 'nitro-ui-lottie'
import { Text as RendererText, View } from 'nitro-ui-renderer'
import { brokenURL, logo, remoteDotLottieURL, remoteJsonURL, watermelon } from '../sources'
import { Screen, Segmented, Toggle, useTheme } from '../ui'
import { frameRows, Hud, lottieRows, RunPanel, useRun, verdict, wait } from './harness'
import { useAutoRun } from './autoRun'

type Step = { name: string; source: LottieSource; broken: boolean }
const steps: Step[] = [
  { name: 'JSON LottieLogo1', source: logo, broken: false },
  { name: 'URL Watermelon', source: { uri: remoteJsonURL }, broken: false },
  { name: 'dotLottie URL', source: { uri: remoteDotLottieURL }, broken: false },
  { name: 'JSON Watermelon', source: watermelon, broken: false },
  { name: "name 'bundled_watermelon'", source: 'bundled_watermelon', broken: false },
  { name: 'Broken URL', source: { uri: brokenURL }, broken: true },
  { name: 'bundle-relative .lottie', source: { uri: 'bundled_star.lottie' }, broken: false },
]
const intervals = [16, 50, 200] as const
const RUN_MS = 10_000

/** One generation per source change. Events are counted against the generation shown now. */
class Generations {
  loaded = new Map<number, number>()
  failed = new Map<number, number>()
  startGeneration = 0
  stale = 0
  staleDetails: string[] = []
  loadedTotal = 0
  failedTotal = 0

  reset() {
    this.loaded.clear()
    this.failed.clear()
    this.stale = 0
    this.staleDetails = []
    this.loadedTotal = 0
    this.failedTotal = 0
  }
}

/** Switches the source of one view quickly between JSON, URL, dotLottie, name and a broken URL. */
export function SourceSwap() {
  const theme = useTheme()
  const [interval, setIntervalMs] = useState<(typeof intervals)[number]>(50)
  const [cache, setCache] = useState(false)
  const [generation, setGeneration] = useState(0)
  const [counts] = useState(() => new Generations())
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const step = steps[generation % steps.length]!
  // The generation shown now. Set in render: a synchronous load reports from the commit of this render.
  const current = useRef({ generation, broken: step.broken })
  current.current = { generation, broken: step.broken }

  const onLoaded = () => {
    const { generation: shown, broken } = current.current
    counts.loadedTotal += 1
    const loaded = (counts.loaded.get(shown) ?? 0) + 1
    counts.loaded.set(shown, loaded)
    if (loaded > 1 || broken) {
      counts.stale += 1
      counts.staleDetails.push(`#${shown} ${steps[shown % steps.length]!.name}: loaded ${loaded}`)
    }
  }
  const onFailure = (error: string) => {
    const { generation: shown, broken } = current.current
    counts.failedTotal += 1
    counts.failed.set(shown, (counts.failed.get(shown) ?? 0) + 1)
    if (!broken) {
      counts.stale += 1
      counts.staleDetails.push(`#${shown} ${steps[shown % steps.length]!.name}: failure ${error}`)
    }
  }

  const { run, running, result } = useRun('Source swap', {
    durationMs: RUN_MS,
    start: () => {
      counts.reset()
      counts.startGeneration = current.current.generation
      timer.current = setInterval(() => setGeneration((value) => value + 1), interval)
    },
    stop: async () => {
      if (timer.current !== undefined) clearInterval(timer.current)
      // Let in-flight loads arrive: a stale one would show up as a second event.
      await wait(4000)
    },
    summarize: (recording, lottie) => {
      const last = current.current.generation
      const lastStep = steps[last % steps.length]!
      const settledOk = lastStep.broken ? counts.failed.get(last) === 1 : counts.loaded.get(last) === 1
      return {
        title: `Swap every ${interval} ms for 10 s, then 4 s to settle, cacheComposition ${cache}`,
        rows: [
          ...frameRows(recording),
          { name: 'Source changes', value: String(last - counts.startGeneration) },
          { name: 'Loaded / failed events', value: `${counts.loadedTotal} / ${counts.failedTotal}` },
          { name: 'Stale or out-of-order events (target 0)', value: String(counts.stale), verdict: verdict(counts.stale === 0) },
          ...counts.staleDetails.slice(0, 3).map((detail, index) => ({ name: `Stale ${index + 1}`, value: detail.slice(0, 120), verdict: 'bad' as const })),
          { name: `Last source (${lastStep.name}) settled once`, value: settledOk ? 'yes' : 'no', verdict: verdict(settledOk) },
          ...lottieRows(lottie),
        ],
      }
    },
  })

  useAutoRun('SourceSwap', { 50: { set: () => setIntervalMs(50), run }, 16: { set: () => setIntervalMs(16), run } })

  return (
    <Screen>
      <Hud />
      <RunPanel
        test="Source swap"
        description="A second event for one source, a load for the broken URL or a failure for a good source counts as stale."
        running={running}
        result={result}
        onRun={() => void run()}
      >
        <Segmented options={intervals} value={interval} onChange={setIntervalMs} label={(value) => `${value} ms`} />
      </RunPanel>
      <View layout={{ marginHorizontal: 16 }}>
        <Toggle label="cacheComposition (off loads every URL again)" value={cache} onChange={setCache} />
      </View>
      <View layout={{ alignItems: 'center', marginTop: 8 }}>
        <LottieView
          source={step.source}
          autoPlay
          loop
          cacheComposition={cache}
          layout={{ width: 200, height: 200 }}
          style={{ background: theme.card, cornerRadius: 16 }}
          onAnimationLoaded={onLoaded}
          onAnimationFailure={onFailure}
        />
        <RendererText color={theme.secondary} fontSize={13} layout={{ marginTop: 6 }}>
          {`#${generation} · ${step.name} · stale ${counts.stale}`}
        </RendererText>
      </View>
    </Screen>
  )
}
