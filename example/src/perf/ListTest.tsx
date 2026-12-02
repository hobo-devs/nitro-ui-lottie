import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { perfHud } from 'app-perfhud'
import { Platform } from 'nitro-ui-core'
import { getLottieDebugStats, LottieView, resetLottieDebugCounters, type LottieDebugStats, type LottieSource } from 'nitro-ui-lottie'
import { createListDataSource, List, Text as RendererText, View, type ListRenderers } from 'nitro-ui-renderer'
import { brokenURL, dynamicText, logo, remoteJsonURL, watermelon } from '../sources'
import { Button, Screen, Toggle, useBottomInset, useTheme } from '../ui'
import {
  average,
  frameRows,
  Hud,
  lottieRows,
  ms,
  percentile,
  platformName,
  RunPanel,
  useRun,
  verdict,
  wait,
  type ResultRow,
  type RunResult,
} from './harness'
import { useAutoRun } from './autoRun'

type Kind = 'json' | 'url' | 'broken'
type RowSource = { name: string; kind: Kind; source: LottieSource }

const jsonSources: RowSource[] = [
  { name: 'LottieLogo1', kind: 'json', source: logo },
  { name: 'Watermelon', kind: 'json', source: watermelon },
  { name: 'DynamicText', kind: 'json', source: dynamicText },
]
const remote: RowSource = { name: 'Watermelon URL', kind: 'url', source: { uri: remoteJsonURL } }
const broken: RowSource = { name: 'Broken URL', kind: 'broken', source: { uri: brokenURL } }

const settledTarget = Platform.OS === 'ios' ? 1 : 0
const ROWS = 600
const SCROLL_SPEED = 1500
const RUN_MS = 10_000

/**
 * Rows use three JSON animations; the recycle test adds a remote URL and a broken URL. The choice is
 * a hash of the index, not `index % 3`: with a cell count that is a multiple of 3, every reused cell
 * would keep its source and the test would never reload.
 */
function sourceFor(index: number, mixed: boolean): RowSource {
  const hash = Math.floor(index * 2654435761) % 1000
  if (mixed && hash % 10 === 3) return remote
  if (mixed && hash % 25 === 7) return broken
  return jsonSources[hash % jsonSources.length]!
}

/** Counts shared by every row. Rows write it from callbacks; the screen reads it on a timer. */
class Tally {
  binds = 0
  /**
   * Rebinds where the new row has the same source as the cell's previous row. Only `recyclingKey`
   * changes, so each one must reload and play again from the start (ADR 0015).
   */
  sameSourceRebinds = 0
  /** Same-source rebinds that got their own `onAnimationLoaded` (or a failure for the broken URL). */
  sameSourceReplays = 0
  bindMs: number[] = []
  loaded = 0
  failures = 0
  finishes = 0
  /** A second `onAnimationLoaded` for one binding. */
  duplicateLoads = 0
  /** `onAnimationLoaded` for a broken source, or `onAnimationFailure` for a good one. */
  wrongSourceEvents = 0
  /** Events delivered to a callback whose row index is not the one the cell shows now. */
  wrongIndexEvents = 0
  loadLatencyMs: number[] = []
  badRows = new Set<number>()

  reset() {
    this.binds = 0
    this.sameSourceRebinds = 0
    this.sameSourceReplays = 0
    this.bindMs = []
    this.loaded = 0
    this.failures = 0
    this.finishes = 0
    this.duplicateLoads = 0
    this.wrongSourceEvents = 0
    this.wrongIndexEvents = 0
    this.loadLatencyMs = []
    this.badRows.clear()
  }

  get stale() {
    return this.duplicateLoads + this.wrongSourceEvents + this.wrongIndexEvents + this.finishes
  }
}

type RowData = { index: number }
type RowTypes = { row: RowData }

let nextCellNumber = 1

function ListRow({ index, mixed, cache, lottie, tally }: { index: number; mixed: boolean; cache: boolean; lottie: boolean; tally: Tally }) {
  const theme = useTheme()
  const row = sourceFor(index, mixed)
  // One binding per row index shown by this cell. Mutated in render on purpose: the list binds a
  // cell synchronously, and callbacks of this binding must compare with what the cell shows now.
  const cell = useRef({ number: 0, index: -1, loaded: 0, bindStart: 0, source: '', sameSource: false, replayed: false })
  if (cell.current.number === 0) cell.current.number = nextCellNumber++
  if (cell.current.index !== index) {
    cell.current.sameSource = cell.current.source === row.name
    if (cell.current.sameSource) tally.sameSourceRebinds += 1
    cell.current.replayed = false
    cell.current.source = row.name
    cell.current.index = index
    cell.current.loaded = 0
    cell.current.bindStart = performance.now()
  }
  // The binding (row index) that got a stale event; a rebind clears the mark.
  const [flaggedIndex, setFlaggedIndex] = useState(-1)
  const flagged = flaggedIndex === index
  useLayoutEffect(() => {
    tally.binds += 1
    tally.bindMs.push(performance.now() - cell.current.bindStart)
    // Counts a bind once per row index; `tally` never changes.
  }, [index])

  const flag = () => {
    tally.badRows.add(index)
    setFlaggedIndex(index)
  }
  // The first load or failure of a same-source binding shows that the `recyclingKey` change reloaded it.
  const countReplay = () => {
    if (index !== cell.current.index || !cell.current.sameSource || cell.current.replayed) return
    cell.current.replayed = true
    tally.sameSourceReplays += 1
  }
  // Each closure keeps the index of its render. The wrapper must deliver every event to the
  // callbacks of the latest render, so `index` always equals the cell's current index.
  const onLoaded = () => {
    tally.loaded += 1
    if (index !== cell.current.index) { tally.wrongIndexEvents += 1; flag() }
    cell.current.loaded += 1
    if (cell.current.loaded === 1) tally.loadLatencyMs.push(performance.now() - cell.current.bindStart)
    if (cell.current.loaded > 1) { tally.duplicateLoads += 1; flag() }
    if (row.kind === 'broken') { tally.wrongSourceEvents += 1; flag() }
    countReplay()
  }
  const onFailure = () => {
    tally.failures += 1
    if (index !== cell.current.index) { tally.wrongIndexEvents += 1; flag() }
    if (row.kind !== 'broken') { tally.wrongSourceEvents += 1; flag() }
    countReplay()
  }
  const onFinish = () => {
    // Every row loops, so no run ends; a rebind must not send a finish either (ADR 0015).
    tally.finishes += 1
    flag()
  }

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 6, height: 76 }} style={{ background: flagged ? 'rgba(229, 72, 77, 0.18)' : theme.card }}>
      {!lottie && <View layout={{ width: 64, height: 64 }} style={{ background: theme.fill, cornerRadius: 8 }} />}
      {lottie && <LottieView
        source={row.source}
        recyclingKey={String(index)}
        autoPlay
        loop
        cacheComposition={cache}
        layout={{ width: 64, height: 64 }}
        style={{ background: theme.fill, cornerRadius: 8 }}
        onAnimationLoaded={onLoaded}
        onAnimationFailure={onFailure}
        onAnimationFinish={onFinish}
      />}
      <View layout={{ marginLeft: 12, flexShrink: 1 }}>
        <RendererText color={theme.text} fontSize={16} fontWeight="semibold">{`#${index} · ${row.name}`}</RendererText>
        <RendererText color={flagged ? theme.bad : theme.secondary} fontSize={12}>
          {flagged ? `STALE EVENT · cell ${cell.current.number}` : `cell ${cell.current.number} · ${row.kind}`}
        </RendererText>
      </View>
    </View>
  )
}

function useDataSource() {
  return useMemo(() => {
    const source = createListDataSource<RowTypes>({ isContentEqualByType: { row: (a, b) => a.data.index === b.data.index } })
    source.replaceData(Array.from({ length: ROWS }, (_, index) => ({ key: String(index), type: 'row' as const, data: { index } })))
    return source
  }, [])
}

function listRows(tally: Tally, hidden: { max: number; settled: number }, final: LottieDebugStats | undefined): ResultRow[] {
  return [
    { name: 'Rows bound', value: String(tally.binds) },
    {
      name: 'Same-source rebinds · replayed (target all)',
      value: `${tally.sameSourceRebinds} · ${tally.sameSourceReplays}`,
      verdict: verdict(tally.sameSourceReplays === tally.sameSourceRebinds),
    },
    { name: 'Bind time avg / p95 / max', value: `${ms(average(tally.bindMs))} / ${ms(percentile(tally.bindMs, 0.95))} / ${ms(Math.max(0, ...tally.bindMs))}` },
    { name: 'Loaded / failed events', value: `${tally.loaded} / ${tally.failures}` },
    { name: 'Load latency p50 / p95', value: `${ms(percentile(tally.loadLatencyMs, 0.5))} / ${ms(percentile(tally.loadLatencyMs, 0.95))}` },
    { name: 'Stale events (target 0)', value: String(tally.stale), verdict: verdict(tally.stale === 0) },
    // Views that play but are not visible. While scrolling, a row at the edge can be attached with
    // no visible pixel for a frame. UICollectionView keeps about one cell beyond the visible area in
    // the window, and it plays (ADR 0015). One second after scrolling stops, Android must be at 0
    // and iOS at most 1.
    {
      name: `Off-screen playing: max scrolling / 1 s after (target ${settledTarget})`,
      value: `${hidden.max} / ${hidden.settled}`,
      verdict: verdict(hidden.settled <= settledTarget),
    },
    { name: 'Views alive / in window at end', value: final === undefined ? '–' : `${final.viewsAlive} / ${final.viewsInWindow}` },
  ]
}

/**
 * The recycled-list test (`mode: 'recycle'`) and the cache comparison (`mode: 'cache'`). Both
 * auto-scroll a 600-row native List at a fixed speed for 10 s.
 */
export function ListTest({ mode }: { mode: 'recycle' | 'cache' }) {
  const theme = useTheme()
  const dataSource = useDataSource()
  const mixed = mode === 'recycle'
  const bottomInset = useBottomInset()
  const [cache, setCache] = useState(true)
  // The control: the same rows with a plain view in place of the LottieView.
  const [withLottie, setWithLottie] = useState(true)
  const [tally] = useState(() => new Tally())
  const [, setTick] = useState(0)
  const [scrolling, setScrolling] = useState(false)
  const [comparison, setComparison] = useState<{ on?: RunResult; off?: RunResult }>({})
  const hidden = useRef({ max: 0, settled: 0, timer: undefined as ReturnType<typeof setInterval> | undefined })
  const test = mode === 'recycle' ? (withLottie ? 'Recycled list' : 'Recycled list, no Lottie') : `Cache ${cache ? 'on' : 'off'}`

  const renderers = useMemo<ListRenderers<RowTypes>>(() => ({
    row: ({ item }) => <ListRow index={item.data.index} mixed={mixed} cache={cache} lottie={withLottie} tally={tally} />,
  }), [mixed, cache, withLottie, tally])

  const { run, running, result } = useRun(test, {
    durationMs: RUN_MS,
    start: async () => {
      perfHud.scrollListToTop()
      await wait(400)
      tally.reset()
      // Scrolling to the top rebinds rows; count only the scrolled run.
      resetLottieDebugCounters()
      hidden.current.max = 0
      hidden.current.timer = setInterval(() => {
        const stats = getLottieDebugStats()
        if (stats !== undefined) hidden.current.max = Math.max(hidden.current.max, stats.viewsPlayingNotVisible)
      }, 100)
      perfHud.startAutoScroll(SCROLL_SPEED)
    },
    stop: async () => {
      perfHud.stopAutoScroll()
      if (hidden.current.timer !== undefined) clearInterval(hidden.current.timer)
    },
    afterRecording: async () => {
      await wait(1000)
      hidden.current.settled = getLottieDebugStats()?.viewsPlayingNotVisible ?? 0
    },
    summarize: (recording, lottie) => {
      const next: RunResult = {
        title: withLottie
          ? `${ROWS} rows, auto-scroll ${SCROLL_SPEED} pt/s, cacheComposition ${cache}${mixed ? ', JSON + URL + broken URL rows' : ', JSON rows'}`
          : `${ROWS} rows, auto-scroll ${SCROLL_SPEED} pt/s, a plain view in place of each LottieView (control)`,
        rows: [...frameRows(recording), ...listRows(tally, hidden.current, lottie), ...lottieRows(lottie)],
      }
      if (mode === 'cache') setComparison((previous) => ({ ...previous, [cache ? 'on' : 'off']: next }))
      return next
    },
  })

  useAutoRun(mode === 'recycle' ? 'RecycledList' : 'CacheList', mode === 'recycle'
    ? { lottie: { set: () => setWithLottie(true), run }, control: { set: () => setWithLottie(false), run } }
    : { on: { set: () => setCache(true), run }, off: { set: () => setCache(false), run } })

  // The tally changes without renders; show it twice a second.
  useLayoutEffect(() => {
    const timer = setInterval(() => {
      setTick((value) => value + 1)
      // Auto-scroll stops by itself at the end of the list.
      if (!perfHud.isAutoScrolling) setScrolling(false)
    }, 500)
    return () => clearInterval(timer)
  }, [])

  const toggleScroll = () => {
    if (scrolling) {
      perfHud.stopAutoScroll()
      setScrolling(false)
    } else {
      setScrolling(perfHud.startAutoScroll(SCROLL_SPEED))
    }
  }

  return (
    <Screen>
      <Hud />
      <RunPanel
        test={test}
        description={mode === 'recycle'
          ? 'Run scrolls 10 s at a fixed speed. Rows pass recyclingKey, so a row with the same source as the cell\'s previous row reloads and plays again. Every row loops, so any finish, a second load for one binding, a load for the broken URL or a failure for a good source is a stale event.'
          : 'Run scrolls 10 s with JSON rows. Run once with the cache on and once off; both results stay below.'}
        running={running}
        result={mode === 'recycle' ? result : undefined}
        onRun={() => void run()}
      >
        <Button small title={scrolling ? 'Stop scroll' : 'Auto-scroll'} onPress={toggleScroll} />
        <Button small title="Top" onPress={() => perfHud.scrollListToTop()} />
        {mode === 'cache' && <View layout={{ marginLeft: 8, minWidth: 170 }}><Toggle label="cacheComposition" value={cache} onChange={(value) => setCache(value)} /></View>}
        {mode === 'recycle' && <View layout={{ marginLeft: 8, minWidth: 130 }}><Toggle label="LottieView" value={withLottie} onChange={(value) => setWithLottie(value)} /></View>}
      </RunPanel>
      {mode === 'cache' && !running && (comparison.on !== undefined || comparison.off !== undefined) && (
        <Comparison on={comparison.on} off={comparison.off} />
      )}
      <RendererText color={theme.secondary} fontSize={12} layout={{ marginHorizontal: 16, marginVertical: 4 }}>
        {`bound ${tally.binds} · loaded ${tally.loaded} · failed ${tally.failures} · stale ${tally.stale}${tally.badRows.size > 0 ? ` (rows ${[...tally.badRows].slice(0, 5).join(', ')})` : ''}`}
      </RendererText>
      <List dataSource={dataSource} renderers={renderers} estimatedItemSize={76} contentPadding={{ bottom: bottomInset }} layout={{ flex: 1 }} />
    </Screen>
  )
}

const comparedRows: [string, string][] = [
  ['Average FPS', 'FPS'],
  ['Dropped frames', 'Dropped frames'],
  ['Main thread busy', 'Main thread busy'],
  ['Bind time avg / p95 / max', 'Bind avg / p95 / max'],
  ['Load latency p50 / p95', 'Load latency p50 / p95'],
  ['Loads: main thread / background / cache hit', 'Loads main / bg / hit'],
  ['Main-thread load time', 'Main-thread load time'],
]

/** One table with the cache-on and cache-off results side by side. */
function Comparison({ on, off }: { on?: RunResult; off?: RunResult }) {
  const theme = useTheme()
  const value = (result: RunResult | undefined, name: string) => result?.rows.find((row) => row.name === name)?.value ?? '–'
  const cell = (text: string, bold: boolean, color = theme.text) => (
    <RendererText color={color} fontSize={12} fontWeight={bold ? 'semibold' : 'regular'} layout={{ flex: 1 }} textAlign="end">{text}</RendererText>
  )
  return (
    <View layout={{ marginHorizontal: 12, marginTop: 8, padding: 12 }} style={{ background: theme.card, cornerRadius: 12 }}>
      <RendererText color={theme.text} fontSize={17} fontWeight="bold">{`Cache on vs off · ${platformName}`}</RendererText>
      <RendererText color={theme.secondary} fontSize={12} layout={{ marginBottom: 6 }}>{`${ROWS} JSON rows, auto-scroll ${SCROLL_SPEED} pt/s for 10 s`}</RendererText>
      <View layout={{ flexDirection: 'row', paddingVertical: 2 }}>
        <RendererText color={theme.secondary} fontSize={12} layout={{ flex: 1.3 }}>{''}</RendererText>
        {cell('cache on', true, theme.secondary)}
        {cell('cache off', true, theme.secondary)}
      </View>
      {comparedRows.map(([name, label]) => (
        <View key={name} layout={{ flexDirection: 'row', paddingVertical: 2 }}>
          <RendererText color={theme.secondary} fontSize={12} layout={{ flex: 1.3 }}>{label}</RendererText>
          {cell(value(on, name), true)}
          {cell(value(off, name), true)}
        </View>
      ))}
    </View>
  )
}
