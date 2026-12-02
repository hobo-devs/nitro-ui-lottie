import { useLayoutEffect, useRef, useState } from 'react'
import { LottieView } from 'nitro-ui-lottie'
import { Text as RendererText, View } from 'nitro-ui-renderer'
import { logo } from '../sources'
import { Screen, Segmented, useTheme } from '../ui'
import { average, frameRows, Hud, ms, percentile, RunPanel, useRun } from './harness'
import { useAutoRun } from './autoRun'

const counts = [1, 10, 25] as const
const RUN_MS = 10_000

/** Drives `progress` of N views from requestAnimationFrame, one React update per frame. */
export function PropStorm() {
  const theme = useTheme()
  const [count, setCount] = useState<(typeof counts)[number]>(1)
  const [progress, setProgress] = useState(0)
  const updates = useRef<number[]>([])
  const frame = useRef<number | undefined>(undefined)
  const renderStart = useRef(0)
  // Render start to layout effect: React render, commit, native setters and afterUpdate().
  renderStart.current = performance.now()
  useLayoutEffect(() => {
    if (frame.current !== undefined) updates.current.push(performance.now() - renderStart.current)
  }, [progress])

  const stopStorm = () => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    frame.current = undefined
  }
  const startStorm = () => {
    stopStorm()
    const begin = performance.now()
    const step = () => {
      setProgress(((performance.now() - begin) % 2000) / 2000)
      frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }
  useLayoutEffect(() => stopStorm, [])

  const { run, running, result } = useRun('Prop storm', {
    durationMs: RUN_MS,
    start: () => {
      updates.current = []
      startStorm()
    },
    stop: stopStorm,
    summarize: (recording) => {
      const values = updates.current
      return {
        title: `${count} LottieLogo1 view${count === 1 ? '' : 's'}, progress set every frame for 10 s`,
        rows: [
          ...frameRows(recording),
          { name: 'Updates', value: String(values.length) },
          { name: 'Update time avg / p95 / max', value: `${ms(average(values))} / ${ms(percentile(values, 0.95))} / ${ms(Math.max(0, ...values))}` },
          { name: 'Update time per view, avg', value: ms(average(values) / count) },
        ],
      }
    },
  })

  useAutoRun('PropStorm', { 1: { set: () => setCount(1), run }, 10: { set: () => setCount(10), run } })

  const size = count === 1 ? 220 : count === 10 ? 96 : 64
  return (
    <Screen>
      <Hud />
      <RunPanel test="Prop storm" description="Update time is React render to layout effect, so it includes the native setters and afterUpdate()." running={running} result={result} onRun={() => void run()}>
        <Segmented options={counts} value={count} onChange={setCount} label={(value) => `${value} view${value === 1 ? '' : 's'}`} />
      </RunPanel>
      <RendererText color={theme.secondary} fontSize={13} layout={{ marginHorizontal: 16, marginTop: 6 }}>{`progress ${progress.toFixed(3)}`}</RendererText>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', padding: 8 }}>
        {Array.from({ length: count }, (_, index) => (
          <LottieView key={index} source={logo} progress={progress} layout={{ width: size, height: size, margin: 2 }} />
        ))}
      </View>
    </Screen>
  )
}
