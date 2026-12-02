import { useState } from 'react'
import { getLottieDebugStats, LottieView, resetLottieDebugCounters } from 'nitro-ui-lottie'
import { ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import { watermelon } from '../sources'
import { Label, Screen, Segmented, Stepper, useTheme } from '../ui'
import { Hud, logResult, recordFor, RunPanel, sweepValue, wait, type ResultRow, type RunResult } from './harness'
import { useAutoRun } from './autoRun'

const sweep = [1, 10, 25, 50, 100] as const

export function sizeFor(count: number): number {
  if (count <= 4) return 150
  if (count <= 16) return 80
  if (count <= 36) return 56
  return 36
}

/** N simultaneous looping LottieViews. */
export function GridStress() {
  const theme = useTheme()
  const [count, setCount] = useState(25)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RunResult | undefined>(undefined)
  const size = sizeFor(count)

  const run = async () => {
    setRunning(true)
    setResult(undefined)
    const rows: ResultRow[] = []
    for (const n of sweep) {
      setCount(n)
      await wait(1500)
      resetLottieDebugCounters()
      const recording = await recordFor(4000)
      const stats = getLottieDebugStats()
      rows.push({ name: `N = ${n}`, value: sweepValue(recording) })
      rows.push({ name: `N = ${n} memory, playing`, value: `${recording.memoryEndMB.toFixed(0)} MB · ${stats?.viewsPlaying ?? '–'} playing` })
    }
    const next = { title: 'Watermelon JSON, autoPlay + loop, 4 s per N after 1.5 s settle', rows }
    logResult('Grid stress', next)
    setResult(next)
    setRunning(false)
  }

  useAutoRun('GridStress', { run: { run } })

  return (
    <Screen>
      <Hud />
      <RunPanel test="Grid stress" description="Run measures N = 1, 10, 25, 50 and 100 in turn." running={running} result={result} onRun={() => void run()}>
        <Stepper value={count} onChange={setCount} min={1} max={100} step={count >= 10 ? 5 : 1} />
      </RunPanel>
      <View layout={{ marginHorizontal: 12 }}>
        <Label>Presets</Label>
        <Segmented options={sweep} value={sweep.includes(count as (typeof sweep)[number]) ? (count as (typeof sweep)[number]) : 1} onChange={setCount} />
      </View>
      <View layout={{ flex: 1, marginTop: 8, overflow: 'hidden' }}>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', padding: 8 }}>
          {Array.from({ length: count }, (_, index) => (
            <LottieView key={index} source={watermelon} autoPlay loop layout={{ width: size, height: size, margin: 1 }} />
          ))}
        </ScrollViewContent>
      </ScrollView>
      </View>
    </Screen>
  )
}
