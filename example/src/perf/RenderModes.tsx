import { useState } from 'react'
import { Platform } from 'nitro-ui-core'
import { LottieView } from 'nitro-ui-lottie'
import { View } from 'nitro-ui-renderer'
import { logo } from '../sources'
import { Screen, Segmented, useTheme } from '../ui'
import { Hud, logResult, recordFor, RunPanel, sweepValue, wait, type ResultRow, type RunResult } from './harness'
import { useAutoRun } from './autoRun'

type Mode = 'AUTOMATIC' | 'HARDWARE' | 'SOFTWARE'
const modes: readonly Mode[] = ['AUTOMATIC', 'HARDWARE', 'SOFTWARE']
const VIEWS = 9
const engines: Record<Mode, string> = Platform.OS === 'ios'
  ? { AUTOMATIC: 'automatic engine', HARDWARE: 'Core Animation engine', SOFTWARE: 'main-thread engine' }
  : { AUTOMATIC: 'RenderMode.AUTOMATIC', HARDWARE: 'RenderMode.HARDWARE', SOFTWARE: 'RenderMode.SOFTWARE' }

/** Nine LottieLogo1 views (48 layers each) in each render mode. */
export function RenderModes() {
  const theme = useTheme()
  const [mode, setMode] = useState<Mode>('AUTOMATIC')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RunResult | undefined>(undefined)

  const run = async () => {
    setRunning(true)
    setResult(undefined)
    const rows: ResultRow[] = []
    for (const next of modes) {
      setMode(next)
      await wait(1500)
      const recording = await recordFor(5000)
      rows.push({ name: `${next} (${engines[next]})`, value: sweepValue(recording) })
      rows.push({ name: `${next} memory`, value: `${recording.memoryEndMB.toFixed(0)} MB` })
    }
    const summary = { title: `${VIEWS} × LottieLogo1, autoPlay + loop, 5 s per mode after 1.5 s settle`, rows }
    logResult('Render modes', summary)
    setResult(summary)
    setRunning(false)
  }

  useAutoRun('RenderModes', { run: { run } })

  return (
    <Screen>
      <Hud />
      <RunPanel test="Render modes" description="Run measures each mode in turn." running={running} result={result} onRun={() => void run()}>
        <Segmented options={modes} value={mode} onChange={setMode} label={(value) => value.slice(0, 4)} />
      </RunPanel>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', padding: 8 }}>
        {Array.from({ length: VIEWS }, (_, index) => (
          <LottieView key={index} source={logo} autoPlay loop renderMode={mode} layout={{ width: 110, height: 110, margin: 2 }} style={{ background: theme.card, cornerRadius: 8 }} />
        ))}
      </View>
    </Screen>
  )
}
