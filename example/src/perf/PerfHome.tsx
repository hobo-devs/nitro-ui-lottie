import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text as RendererText, View } from 'nitro-ui-renderer'
import { usePress, useTheme } from '../ui'

export type PerfRoutes = {
  PerfHome: undefined
  RecycledList: undefined
  CacheList: undefined
}

const tests: { route: Exclude<keyof PerfRoutes, 'PerfHome'>; title: string; detail: string }[] = [
  { route: 'RecycledList', title: 'Recycled list', detail: '600 rows in a native List: reuse, off-screen playback, stale callbacks' },
  { route: 'CacheList', title: 'Cache on vs off', detail: 'The same list with cacheComposition on and off: loads and bind time' },
]

function TestRow({ title, detail, onPress, last }: { title: string; detail: string; onPress: () => void; last: boolean }) {
  const theme = useTheme()
  const gestures = usePress(onPress)
  return (
    <View gestureRecognizers={gestures} layout={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 }} style={{ background: theme.card }}>
      <View layout={{ flex: 1 }}>
        <RendererText color={theme.text} fontSize={16} fontWeight="semibold">{title}</RendererText>
        <RendererText color={theme.secondary} fontSize={13} layout={{ marginTop: 2 }}>{detail}</RendererText>
      </View>
      <RendererText color={theme.secondary} fontSize={20}>›</RendererText>
      {!last && <View layout={{ position: 'absolute', left: 14, right: 0, bottom: 0, height: 0.5 }} style={{ background: theme.separator }} />}
    </View>
  )
}

export function PerfHome() {
  const theme = useTheme()
  const navigation = useNavigation<StackNavigationProp<PerfRoutes>>()
  return (
    <ScrollView layout={{ flex: 1 }} style={{ background: theme.background }}>
      <ScrollViewContent layout={{ padding: 16 }}>
        <RendererText color={theme.secondary} fontSize={13} layout={{ marginBottom: 8, marginHorizontal: 4 }}>
          Each test has a Run button that runs a fixed scenario and shows a summary. The HUD measures frames natively. Numbers from a simulator or an emulator are not device numbers.
        </RendererText>
        <View layout={{ overflow: 'hidden' }} style={{ cornerRadius: 12 }}>
          {tests.map((test, index) => (
            <TestRow key={test.route} title={test.title} detail={test.detail} last={index === tests.length - 1} onPress={() => navigation.push(test.route)} />
          ))}
        </View>
      </ScrollViewContent>
    </ScrollView>
  )
}
