import { Platform } from 'nitro-ui-core'
import { createBottomTabNavigator, createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import homeIcon from './assets/icons/home.svg'
import { Playground } from './Playground'

const Tab = createBottomTabNavigator<{ PlaygroundTab: undefined }>()
const PlaygroundStack = createStackNavigator<{ Playground: undefined }>()

function PlaygroundTab() {
  return (
    <PlaygroundStack.Navigator>
      <PlaygroundStack.Screen name="Playground" component={Playground} options={{ title: 'Playground' }} />
    </PlaygroundStack.Navigator>
  )
}

export function App() {
  return (
    <NavigationContainer>
      <Tab.Navigator>
        <Tab.Screen name="PlaygroundTab" component={PlaygroundTab} options={{ title: 'Playground', tabBarIcon: Platform.select({ ios: { sfSymbol: 'play.rectangle' }, android: homeIcon }) }} />
      </Tab.Navigator>
    </NavigationContainer>
  )
}
