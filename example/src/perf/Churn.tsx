import { useEffect, useState } from 'react'
import { perfHud } from 'app-perfhud'
import { getLottieDebugStats, LottieView, resetLottieDebugCounters } from 'nitro-ui-lottie'
import { Text as RendererText, View } from 'nitro-ui-renderer'
import { watermelon } from '../sources'
import { Screen, Segmented, useTheme } from '../ui'
import { average, frameRows, Hud, logResult, lottieRows, mb, ms, nextFrame, RunPanel, verdict, wait, type RunResult } from './harness'
import { useAutoRun } from './autoRun'

const VIEWS = 50
const cycleOptions = [10, 50, 100] as const

/** Mounts and unmounts 50 LottieViews per cycle. */
export function Churn() {
  const theme = useTheme()
  const [cycles, setCycles] = useState<(typeof cycleOptions)[number]>(50)
  const [mounted, setMounted] = useState(false)
  const [cycle, setCycle] = useState(0)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RunResult | undefined>(undefined)
  const [live, setLive] = useState({ alive: 0, inWindow: 0, memory: 0 })

  useEffect(() => {
    const timer = setInterval(() => {
      const stats = getLottieDebugStats()
      setLive({ alive: stats?.viewsAlive ?? 0, inWindow: stats?.viewsInWindow ?? 0, memory: perfHud.sample().memoryMB })
    }, 500)
    return () => clearInterval(timer)
  }, [])

  const run = async () => {
    setRunning(true)
    setResult(undefined)
    await wait(500)
    const before = getLottieDebugStats()
    const memoryBefore = perfHud.memoryMB()
    resetLottieDebugCounters()
    perfHud.startRecording()
    const cycleMs: number[] = []
    for (let index = 0; index < cycles; index++) {
      const start = performance.now()
      setCycle(index + 1)
      setMounted(true)
      await nextFrame()
      await nextFrame()
      setMounted(false)
      await nextFrame()
      cycleMs.push(performance.now() - start)
    }
    const recording = perfHud.stopRecording()
    const right = getLottieDebugStats()
    await wait(3000)
    const settled = getLottieDebugStats()
    const memoryAfter = perfHud.memoryMB()
    const next: RunResult = {
      title: `${cycles} cycles × ${VIEWS} views (mount, 2 frames, unmount, 1 frame), Watermelon JSON`,
      rows: [
        ...frameRows(recording),
        { name: 'Cycle time avg', value: ms(average(cycleMs)) },
        { name: 'Views created', value: String(cycles * VIEWS) },
        ...lottieRows(right),
        {
          name: 'In window before → after (target: same)',
          value: `${before?.viewsInWindow ?? '–'} → ${settled?.viewsInWindow ?? '–'}`,
          verdict: verdict(before?.viewsInWindow === settled?.viewsInWindow),
        },
        {
          name: 'Playing but not visible after (target 0)',
          value: String(settled?.viewsPlayingNotVisible ?? '–'),
          verdict: verdict((settled?.viewsPlayingNotVisible ?? 0) === 0),
        },
        { name: 'Alive before → right after → +3 s', value: `${before?.viewsAlive ?? '–'} → ${right?.viewsAlive ?? '–'} → ${settled?.viewsAlive ?? '–'}` },
        { name: 'Memory before → +3 s after', value: `${mb(memoryBefore)} → ${mb(memoryAfter)} (${memoryAfter >= memoryBefore ? '+' : ''}${(memoryAfter - memoryBefore).toFixed(1)})` },
      ],
    }
    logResult('Mount/unmount churn', next)
    setResult(next)
    setRunning(false)
  }

  useAutoRun('Churn', { run: { run } })

  return (
    <Screen>
      <Hud />
      <RunPanel
        test="Mount/unmount churn"
        description="Alive counts views native code still holds; it drops only after the garbage collectors run (ADR 0018)."
        running={running}
        result={result}
        onRun={() => void run()}
      >
        <Segmented options={cycleOptions} value={cycles} onChange={setCycles} label={(value) => `${value} cycles`} />
      </RunPanel>
      <RendererText color={theme.secondary} fontSize={13} layout={{ marginHorizontal: 16, marginTop: 8 }}>
        {`cycle ${cycle}/${cycles} · alive ${live.alive} · in window ${live.inWindow} · memory ${live.memory.toFixed(0)} MB`}
      </RendererText>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', padding: 8 }}>
        {mounted && Array.from({ length: VIEWS }, (_, index) => (
          <LottieView key={index} source={watermelon} autoPlay loop layout={{ width: 36, height: 36, margin: 1 }} />
        ))}
      </View>
    </Screen>
  )
}
