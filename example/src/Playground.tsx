import { useCallback, useRef, useState } from 'react'
import { Platform } from 'nitro-ui-core'
import { LottieView, type ColorFilter, type LottieViewRef } from 'nitro-ui-lottie'
import { ScrollView, ScrollViewContent, Text as RendererText, View } from 'nitro-ui-renderer'
import { sourceOptions } from './sources'
import { Button, Label, Row, Screen, Section, Segmented, Slider, Text, Toggle, useTheme } from './ui'

type ResizeMode = 'contain' | 'cover' | 'center'
type RenderMode = 'AUTOMATIC' | 'HARDWARE' | 'SOFTWARE'
type ColorFilterChoice = 'none' | 'all' | 'keypaths'
type LogEntry = { id: number; time: string; text: string; kind: 'event' | 'call' | 'error' }

const speeds = [-2, -1, -0.5, 0.5, 1, 2] as const
const durations = [0, 1000, 3000, 8000] as const
const colorFilterSets: Record<ColorFilterChoice, ColorFilter[]> = {
  none: [],
  all: [{ keypath: '**', color: '#e5484d' }],
  // LottieLogo1 layer names: the letters' blue and yellow strokes.
  keypaths: [
    { keypath: 'O-B', color: '#1f9d4a' },
    { keypath: 'L-B', color: '#1f9d4a' },
    { keypath: 'T1a-B', color: '#1f9d4a' },
    { keypath: 'T2a-B', color: '#1f9d4a' },
    { keypath: 'I-Y', color: '#8e4ec6' },
    { keypath: 'E1-Y', color: '#8e4ec6' },
    { keypath: 'E2-Y', color: '#8e4ec6' },
  ],
}
const textFiltersIOS = [
  { keypath: 'Text - 1', text: 'NITRO' },
  { keypath: 'Text - 4', text: 'LOTTIE' },
]
const textFiltersAndroid = [{ find: 'CHANGE', replace: 'NITRO' }]

function clock(): string {
  const now = new Date()
  const pad = (value: number, size = 2) => String(value).padStart(size, '0')
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}`
}

export function Playground() {
  const theme = useTheme()
  const lottie = useRef<LottieViewRef>(null)
  const [sourceId, setSourceId] = useState('json')
  const [loop, setLoop] = useState(true)
  const [autoPlay, setAutoPlay] = useState(true)
  const [speed, setSpeed] = useState<number>(1)
  const [duration, setDuration] = useState<number>(0)
  const [progress, setProgress] = useState(0)
  const [resizeMode, setResizeMode] = useState<ResizeMode>('contain')
  const [renderMode, setRenderMode] = useState<RenderMode>('AUTOMATIC')
  const [colorFilter, setColorFilter] = useState<ColorFilterChoice>('none')
  const [textFilters, setTextFilters] = useState(false)
  const [cacheComposition, setCacheComposition] = useState(true)
  const [recyclingKey, setRecyclingKey] = useState(0)
  const [mergePaths, setMergePaths] = useState(false)
  const [opacityToLayers, setOpacityToLayers] = useState(false)
  const [safeMode, setSafeMode] = useState(false)
  const [hardwareAcceleration, setHardwareAcceleration] = useState(false)
  const [log, setLog] = useState<LogEntry[]>([])
  const nextId = useRef(0)

  const add = useCallback((text: string, kind: LogEntry['kind']) => {
    const entry = { id: nextId.current++, time: clock(), text, kind }
    console.log(`[playground] ${entry.time} ${text}`)
    setLog((entries) => [entry, ...entries].slice(0, 40))
  }, [])
  const call = (text: string, action: (ref: LottieViewRef) => void) => {
    add(text, 'call')
    if (lottie.current !== null) action(lottie.current)
  }

  const option = sourceOptions.find((candidate) => candidate.id === sourceId) ?? sourceOptions[0]!
  const isText = sourceId === 'text'

  return (
    <Screen>
        <View layout={{ marginHorizontal: 16, marginTop: 8, height: 220, overflow: 'hidden' }} style={{ background: theme.card, cornerRadius: 16, cornerCurve: 'continuous' }}>
          <LottieView
            ref={lottie}
            source={option.source}
            recyclingKey={String(recyclingKey)}
            loop={loop}
            autoPlay={autoPlay}
            speed={speed}
            duration={duration === 0 ? undefined : duration}
            progress={progress}
            resizeMode={resizeMode}
            renderMode={renderMode}
            colorFilters={colorFilterSets[colorFilter]}
            textFiltersIOS={isText && textFilters ? textFiltersIOS : undefined}
            textFiltersAndroid={isText && textFilters ? textFiltersAndroid : undefined}
            cacheComposition={cacheComposition}
            enableMergePathsAndroidForKitKatAndAbove={mergePaths}
            applyOpacityToLayersAndroid={opacityToLayers}
            enableSafeModeAndroid={safeMode}
            hardwareAccelerationAndroid={hardwareAcceleration}
            layout={{ flex: 1 }}
            onAnimationLoaded={() => add('onAnimationLoaded', 'event')}
            onAnimationFinish={(isCancelled) => add(`onAnimationFinish(isCancelled: ${isCancelled})`, 'event')}
            onAnimationFailure={(error) => add(`onAnimationFailure: ${error}`, 'error')}
          />
        </View>
        <RendererText color={theme.secondary} fontSize={13} textAlign="center" layout={{ marginTop: 6 }}>{option.note}</RendererText>
        <RendererText
          color={log[0]?.kind === 'error' ? theme.bad : theme.text}
          fontSize={12}
          numberOfLines={1}
          textAlign="center"
          layout={{ marginTop: 2, marginHorizontal: 16 }}
        >
          {log[0] === undefined ? 'No events yet' : `${log[0].time}  ${log[0].kind === 'call' ? '→ ' : ''}${log[0].text}`}
        </RendererText>
        <View layout={{ flex: 1, marginTop: 4, overflow: 'hidden' }}>
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingBottom: 32 }}>

        <Section title="Source">
          <Segmented options={sourceOptions.map((candidate) => candidate.id)} value={sourceId} onChange={setSourceId} label={(id) => sourceOptions.find((candidate) => candidate.id === id)?.label ?? id} />
          <Toggle label="cacheComposition" value={cacheComposition} onChange={setCacheComposition} />
          <Row>
            <Button small title="recyclingKey++" onPress={() => { add(`recyclingKey ${recyclingKey + 1}`, 'call'); setRecyclingKey(recyclingKey + 1) }} />
          </Row>
          <RendererText color={theme.secondary} fontSize={12} layout={{ marginTop: 4 }}>
            {`recyclingKey ${recyclingKey}. A new key reloads the same source, as a reused list row does, and autoPlay starts it again.`}
          </RendererText>
        </Section>

        <Section title="Methods">
          <Row>
            <Button small title="play()" onPress={() => call('play()', (ref) => ref.play())} />
            <Button small title="play(30, 120)" onPress={() => call('play(30, 120)', (ref) => ref.play(30, 120))} />
            <Button small title="play(120, 30)" onPress={() => call('play(120, 30) reversed', (ref) => ref.play(120, 30))} />
          </Row>
          <Row>
            <Button small title="pause()" onPress={() => call('pause()', (ref) => ref.pause())} />
            <Button small title="resume()" onPress={() => call('resume()', (ref) => ref.resume())} />
            <Button small title="reset()" onPress={() => call('reset()', (ref) => ref.reset())} />
          </Row>
          <RendererText color={theme.secondary} fontSize={12} layout={{ marginTop: 4 }}>
            resume() while a run plays does nothing and sends no event.
          </RendererText>
        </Section>

        <Section title="Playback">
          <Toggle label="loop" value={loop} onChange={setLoop} />
          <Toggle label="autoPlay" value={autoPlay} onChange={setAutoPlay} />
          <Label>speed</Label>
          <Segmented options={speeds} value={speed as (typeof speeds)[number]} onChange={setSpeed} label={(value) => `${value}×`} />
          <Label>duration (overrides speed)</Label>
          <Segmented options={durations} value={duration as (typeof durations)[number]} onChange={setDuration} label={(value) => (value === 0 ? 'off' : `${value / 1000} s`)} />
          <Label>{`progress ${progress.toFixed(2)}`}</Label>
          <Slider value={progress} onChange={setProgress} />
          <Row>
            {[0, 0.25, 0.5, 0.75, 1].map((value) => (
              <Button key={value} small title={String(value)} onPress={() => setProgress(value)} />
            ))}
          </Row>
          <RendererText color={theme.secondary} fontSize={12} layout={{ marginTop: 4 }}>
            With autoPlay and loop, a progress change seeks there, then loops the whole animation.
          </RendererText>
        </Section>

        <Section title="Display">
          <Label>resizeMode</Label>
          <Segmented options={['contain', 'cover', 'center'] as const} value={resizeMode} onChange={setResizeMode} />
          <Label>renderMode</Label>
          <Segmented options={['AUTOMATIC', 'HARDWARE', 'SOFTWARE'] as const} value={renderMode} onChange={setRenderMode} />
        </Section>

        <Section title="Filters">
          <Label>colorFilters</Label>
          <Segmented
            options={['none', 'all', 'keypaths'] as const}
            value={colorFilter}
            onChange={setColorFilter}
            label={(value) => (value === 'all' ? "'**' red" : value === 'keypaths' ? 'Letters' : 'None')}
          />
          <Toggle label={`Text filters (${Platform.OS === 'ios' ? 'textFiltersIOS' : 'textFiltersAndroid'}, Text source)`} value={textFilters} onChange={setTextFilters} />
          <RendererText color={theme.secondary} fontSize={12}>
            imageAssetsFolder is not shown: none of the example animations has image assets.
          </RendererText>
        </Section>

        <Section title="Android only">
          <Toggle label="enableMergePathsAndroidForKitKatAndAbove" value={mergePaths} onChange={setMergePaths} />
          <Toggle label="applyOpacityToLayersAndroid" value={opacityToLayers} onChange={setOpacityToLayers} />
          <Toggle label="enableSafeModeAndroid" value={safeMode} onChange={setSafeMode} />
          <Toggle label="hardwareAccelerationAndroid" value={hardwareAcceleration} onChange={setHardwareAcceleration} />
        </Section>

        <Section title="Event log" right={<Button small title="Clear" onPress={() => setLog([])} />}>
          {log.length === 0 && <Text color={theme.secondary}>No events yet.</Text>}
          {log.map((entry) => (
            <View key={entry.id} layout={{ flexDirection: 'row', paddingVertical: 2 }}>
              <RendererText color={theme.secondary} fontSize={12} layout={{ width: 92 }}>{entry.time}</RendererText>
              <RendererText
                color={entry.kind === 'error' ? theme.bad : entry.kind === 'call' ? theme.secondary : theme.text}
                fontSize={12}
                layout={{ flexShrink: 1 }}
              >
                {entry.kind === 'call' ? `→ ${entry.text}` : entry.text}
              </RendererText>
            </View>
          ))}
        </Section>
          </ScrollViewContent>
        </ScrollView>
      </View>
    </Screen>
  )
}
