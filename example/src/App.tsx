import { Platform } from 'nitro-ui-core'
import { createBottomTabNavigator, createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import exploreIcon from './assets/icons/explore.svg'
import homeIcon from './assets/icons/home.svg'
import { Churn } from './perf/Churn'
import { GridStress } from './perf/GridStress'
import { ListTest } from './perf/ListTest'
import { autoRunPlan } from './perf/autoRun'
import { PerfHome, type PerfRoutes } from './perf/PerfHome'
import { PropStorm } from './perf/PropStorm'
import { RenderModes } from './perf/RenderModes'
import { SourceSwap } from './perf/SourceSwap'
import { Playground } from './Playground'

const Tab = createBottomTabNavigator<{ PlaygroundTab: undefined; PerformanceTab: undefined }>()
const PlaygroundStack = createStackNavigator<{ Playground: undefined }>()
const PerfStack = createStackNavigator<PerfRoutes>()

function RecycledList() {
  return <ListTest mode="recycle" />
}

function CacheList() {
  return <ListTest mode="cache" />
}

function PlaygroundTab() {
  return (
    <PlaygroundStack.Navigator>
      <PlaygroundStack.Screen name="Playground" component={Playground} options={{ title: 'Playground' }} />
    </PlaygroundStack.Navigator>
  )
}

function PerformanceTab() {
  return (
    <PerfStack.Navigator initialRouteName="PerfHome">
      <PerfStack.Screen name="PerfHome" component={PerfHome} options={{ title: 'Performance' }} />
      <PerfStack.Screen name="RecycledList" component={RecycledList} options={{ title: 'Recycled list' }} />
      <PerfStack.Screen name="CacheList" component={CacheList} options={{ title: 'Cache on vs off' }} />
      <PerfStack.Screen name="GridStress" component={GridStress} options={{ title: 'Grid stress' }} />
      <PerfStack.Screen name="Churn" component={Churn} options={{ title: 'Mount/unmount churn' }} />
      <PerfStack.Screen name="PropStorm" component={PropStorm} options={{ title: 'Prop storm' }} />
      <PerfStack.Screen name="SourceSwap" component={SourceSwap} options={{ title: 'Source swap' }} />
      <PerfStack.Screen name="RenderModes" component={RenderModes} options={{ title: 'Render modes' }} />
    </PerfStack.Navigator>
  )
}

export function App() {
  return (
    <NavigationContainer>
      <Tab.Navigator initialRouteName={autoRunPlan === undefined ? 'PlaygroundTab' : 'PerformanceTab'}>
        <Tab.Screen name="PlaygroundTab" component={PlaygroundTab} options={{ title: 'Playground', tabBarIcon: Platform.select({ ios: { sfSymbol: 'play.rectangle' }, android: homeIcon }) }} />
        <Tab.Screen name="PerformanceTab" component={PerformanceTab} options={{ title: 'Performance', tabBarIcon: Platform.select({ ios: { sfSymbol: 'gauge.with.dots.needle.67percent' }, android: exploreIcon }) }} />
      </Tab.Navigator>
    </NavigationContainer>
  )
}
