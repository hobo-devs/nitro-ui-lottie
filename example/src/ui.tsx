import { useMemo, useRef, type ReactNode } from 'react'
import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  PanGestureRecognizer,
  Text as RendererText,
  View,
  useColorScheme,
  useSafeAreaInsets,
  type TextProps,
  type ViewRef,
} from 'nitro-ui-renderer'

export type Theme = {
  dark: boolean
  background: string
  card: string
  text: string
  secondary: string
  separator: string
  fill: string
  accent: string
  accentText: string
  good: string
  bad: string
  warn: string
}

const light: Theme = {
  dark: false,
  background: '#f2f2f7',
  card: '#ffffff',
  text: '#000000',
  secondary: '#6c6c70',
  separator: '#d1d1d6',
  fill: 'rgba(120, 120, 128, 0.12)',
  accent: '#0a7cff',
  accentText: '#ffffff',
  good: '#1f9d4a',
  bad: '#e5484d',
  warn: '#c27c0e',
}

const dark: Theme = {
  dark: true,
  background: '#000000',
  card: '#1c1c1e',
  text: '#ffffff',
  secondary: '#98989f',
  separator: '#38383a',
  fill: 'rgba(120, 120, 128, 0.32)',
  accent: '#3d9bff',
  accentText: '#ffffff',
  good: '#3dd56d',
  bad: '#ff6369',
  warn: '#f5b041',
}

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light
}

/** Text in the theme's text color unless `color` is set. */
export function Text(props: TextProps) {
  const theme = useTheme()
  return <RendererText color={theme.text} fontSize={15} {...props} />
}

/** A press gesture with a small scale feedback. The latest `onPress` always runs. */
export function usePress(onPress: (() => void) | undefined) {
  const latest = useRef(onPress)
  latest.current = onPress
  return useMemo(() => {
    const gesture = new LongPressGestureRecognizer()
    gesture.minimumPressDuration = 0
    gesture.onLongPress = ({ state }, view) => {
      if (state === GestureRecognizerState.Began) {
        view.animate(0.12, AnimationCurve.EaseOut, () => view.setScale(0.96, 0.96, 1)).startAnimation()
      }
      if (state === GestureRecognizerState.Ended || state === GestureRecognizerState.Cancelled) {
        view.animate(0.12, AnimationCurve.EaseOut, () => view.setScale(1, 1, 1)).startAnimation()
      }
      if (state === GestureRecognizerState.Ended) latest.current?.()
    }
    return [gesture]
  }, [])
}

export function Button({
  title,
  onPress,
  kind = 'plain',
  small = false,
  disabled = false,
}: {
  title: string
  onPress: () => void
  kind?: 'plain' | 'primary' | 'danger'
  small?: boolean
  disabled?: boolean
}) {
  const theme = useTheme()
  const gestures = usePress(disabled ? undefined : onPress)
  const background = kind === 'primary' ? theme.accent : kind === 'danger' ? theme.bad : theme.fill
  const color = kind === 'plain' ? theme.accent : theme.accentText
  return (
    <View
      gestureRecognizers={gestures}
      layout={{ paddingVertical: small ? 6 : 10, paddingHorizontal: small ? 10 : 14, margin: 3, alignItems: 'center' }}
      style={{ background, cornerRadius: small ? 8 : 10, cornerCurve: 'continuous', opacity: disabled ? 0.4 : 1 }}
    >
      <RendererText color={color} fontSize={small ? 13 : 15} fontWeight="semibold">{title}</RendererText>
    </View>
  )
}

/** A row of mutually exclusive options. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label = String,
}: {
  options: readonly T[]
  value: T
  onChange: (value: T) => void
  label?: (value: T) => string
}) {
  const theme = useTheme()
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', padding: 2 }} style={{ background: theme.fill, cornerRadius: 9 }}>
      {options.map((option) => (
        <SegmentedItem key={String(option)} selected={option === value} title={label(option)} onPress={() => onChange(option)} />
      ))}
    </View>
  )
}

function SegmentedItem({ selected, title, onPress }: { selected: boolean; title: string; onPress: () => void }) {
  const theme = useTheme()
  const gestures = usePress(onPress)
  return (
    <View
      gestureRecognizers={gestures}
      layout={{ paddingVertical: 6, paddingHorizontal: 10, flexGrow: 1, alignItems: 'center' }}
      style={{ background: selected ? theme.card : 'transparent', cornerRadius: 7 }}
    >
      <RendererText color={theme.text} fontSize={13} fontWeight={selected ? 'semibold' : 'regular'}>{title}</RendererText>
    </View>
  )
}

/** A label with an on/off pill. */
export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  const theme = useTheme()
  const gestures = usePress(() => onChange(!value))
  return (
    <View gestureRecognizers={gestures} layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
      <Text layout={{ flexShrink: 1, marginRight: 8 }}>{label}</Text>
      <View
        layout={{ width: 46, height: 28, padding: 2, alignItems: value ? 'flex-end' : 'flex-start' }}
        style={{ background: value ? theme.good : theme.fill, cornerRadius: 14 }}
      >
        <View layout={{ width: 24, height: 24 }} style={{ background: '#ffffff', cornerRadius: 12 }} />
      </View>
    </View>
  )
}

/** A rounded group with an optional title. */
export function Section({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  const theme = useTheme()
  return (
    <View layout={{ marginHorizontal: 16, marginTop: 16 }}>
      {title !== undefined && (
        <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, marginHorizontal: 4 }}>
          <RendererText color={theme.secondary} fontSize={13} fontWeight="semibold">{title.toUpperCase()}</RendererText>
          {right}
        </View>
      )}
      <View layout={{ padding: 12 }} style={{ background: theme.card, cornerRadius: 12, cornerCurve: 'continuous' }}>
        {children}
      </View>
    </View>
  )
}

export function Row({ children, wrap = true }: { children: ReactNode; wrap?: boolean }) {
  return <View layout={{ flexDirection: 'row', flexWrap: wrap ? 'wrap' : 'nowrap', alignItems: 'center', marginVertical: 2 }}>{children}</View>
}

export function Label({ children }: { children: string }) {
  const theme = useTheme()
  return <RendererText color={theme.secondary} fontSize={13} layout={{ marginTop: 8, marginBottom: 4 }}>{children}</RendererText>
}

/** A horizontal slider driven by a pan gesture. `value` is between 0 and 1. */
export function Slider({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const theme = useTheme()
  const track = useRef<ViewRef>(null)
  const latest = useRef({ value, onChange })
  latest.current = { value, onChange }
  const gestures = useMemo(() => {
    let startValue = 0
    let width = 1
    const pan = new PanGestureRecognizer()
    pan.onPan = (recognizer, view) => {
      if (recognizer.state === GestureRecognizerState.Began) {
        startValue = latest.current.value
        width = Math.max(1, track.current?.getFrame().width ?? view.getFrame().width)
      }
      if (recognizer.state === GestureRecognizerState.Began || recognizer.state === GestureRecognizerState.Changed) {
        const next = startValue + recognizer.translation(view).x / width
        latest.current.onChange(Math.min(1, Math.max(0, next)))
      }
    }
    return [pan]
  }, [])
  const percent = `${Math.round(value * 1000) / 10}%` as const
  return (
    <View gestureRecognizers={gestures} layout={{ height: 32, justifyContent: 'center' }}>
      <View ref={track} layout={{ height: 6 }} style={{ background: theme.fill, cornerRadius: 3 }}>
        <View layout={{ height: 6, width: percent }} style={{ background: theme.accent, cornerRadius: 3 }} />
      </View>
    </View>
  )
}

/** − value + */
export function Stepper({ value, onChange, min, max, step = 1, format = String }: {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  format?: (value: number) => string
}) {
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
      <Button small title="−" onPress={() => onChange(Math.max(min, round(value - step)))} />
      <Text layout={{ minWidth: 56 }} textAlign="center" fontWeight="semibold">{format(value)}</Text>
      <Button small title="+" onPress={() => onChange(Math.min(max, round(value + step)))} />
    </View>
  )
}

function round(value: number) {
  return Math.round(value * 1000) / 1000
}

/** Two columns: a name and a value. */
export function Stat({ name, value, color }: { name: string; value: string; color?: string }) {
  const theme = useTheme()
  return (
    <View layout={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }}>
      <RendererText color={theme.secondary} fontSize={14}>{name}</RendererText>
      <RendererText color={color ?? theme.text} fontSize={14} fontWeight="semibold">{value}</RendererText>
    </View>
  )
}

/** A screen root below the navigation bar, with the theme background. Children handle the bottom inset. */
export function Screen({ children }: { children: ReactNode }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View layout={{ flex: 1, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }} style={{ background: theme.background }}>
      {children}
    </View>
  )
}

/** Bottom space for scrolling content above the tab bar. */
export function useBottomInset(): number {
  return useSafeAreaInsets().bottom + 16
}
