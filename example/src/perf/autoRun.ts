import { useEffect, useRef } from 'react'
import { perfHud } from 'app-perfhud'
import type { PerfRoutes } from './PerfHome'
import { wait } from './harness'

/**
 * Unattended runs, for a phone that the device tools cannot drive (ADR 0019). Launch the app with
 * `-PerfAutoRun <plan>`; the app opens the Performance tab, runs each step and logs its
 * `[perf-result]` line, then `[perf-auto] done`. The last test's screen stays open. A plan is
 * `all` or a comma-separated list of steps.
 */
type TestRoute = Exclude<keyof PerfRoutes, 'PerfHome'>

/** Step name → the screen and the variant its `useAutoRun` handler runs. */
const steps = {
  list: ['RecycledList', 'lottie'],
  control: ['RecycledList', 'control'],
  cacheOn: ['CacheList', 'on'],
  cacheOff: ['CacheList', 'off'],
  grid: ['GridStress', 'run'],
  churn: ['Churn', 'run'],
  storm1: ['PropStorm', '1'],
  storm10: ['PropStorm', '10'],
  swap50: ['SourceSwap', '50'],
  swap16: ['SourceSwap', '16'],
  render: ['RenderModes', 'run'],
} as const satisfies Record<string, readonly [TestRoute, string]>

type StepName = keyof typeof steps
const all: StepName[] = ['list', 'list', 'control', 'cacheOn', 'cacheOff', 'grid', 'churn', 'storm1', 'storm10', 'swap50', 'swap16', 'render']

function parse(plan: string): StepName[] {
  if (plan === 'all') return all
  return plan.split(',').map((name) => {
    if (!(name in steps)) throw new Error(`PerfAutoRun: unknown step "${name}"`)
    return name as StepName
  })
}

export const autoRunPlan = perfHud.autoRunPlan

type Runner = (variant: string) => Promise<void>
/** `set` changes the screen's options; `run` runs from the render after that change. */
type Variant = { set?: () => void; run: () => Promise<void> }
const waiting = new Map<TestRoute, (runner: Runner) => void>()
let started = false

/** Called by a test screen: hands the auto-run its variants when the plan waits for this screen. */
export function useAutoRun(route: TestRoute, variants: Record<string, Variant>) {
  const latest = useRef(variants)
  latest.current = variants
  useEffect(() => {
    const resolve = waiting.get(route)
    if (resolve === undefined) return
    waiting.delete(route)
    resolve(async (variant) => {
      const set = latest.current[variant]?.set
      if (latest.current[variant] === undefined) throw new Error(`PerfAutoRun: ${route} has no variant "${variant}"`)
      set?.()
      await wait(1000)
      await latest.current[variant]!.run()
    })
  }, [route])
}

/** Runs the launch plan once. Each step opens its screen, runs, and goes back, except the last. */
export async function runAutoPlan(navigation: { push: (route: TestRoute) => void; goBack: () => void }) {
  if (autoRunPlan === undefined || started) return
  started = true
  const plan = parse(autoRunPlan)
  console.log(`[perf-auto] start ${plan.join(',')}`)
  await wait(3000)
  let index = 0
  while (index < plan.length) {
    const route = steps[plan[index]!][0]
    const screen = new Promise<Runner>((resolve) => waiting.set(route, resolve))
    navigation.push(route)
    const runner = await screen
    // Consecutive steps on one screen run without leaving it.
    while (index < plan.length && steps[plan[index]!][0] === route) {
      const [, variant] = steps[plan[index]!]
      await wait(2000)
      console.log(`[perf-auto] step ${plan[index]} (${route} ${variant})`)
      await runner(variant)
      index += 1
    }
    // The last screen stays open, so its result can be captured.
    if (index < plan.length) {
      navigation.goBack()
      await wait(2000)
    }
  }
  console.log('[perf-auto] done')
}
