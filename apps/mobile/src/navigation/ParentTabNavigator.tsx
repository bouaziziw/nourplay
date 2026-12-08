import React, { useContext } from 'react'
import { Text, View } from 'react-native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { SafeAreaView } from 'react-native-safe-area-context'
import { AuthContext } from '../hooks/useAuth'
import { ChildSessionContext } from '../hooks/useChildSession'
import { Logo } from '../components/Logo'
import { ParentTabBar } from '../components/ParentTabBar'
import { TvFocusable } from '../components/TvFocusable'
import { TV_THEME } from '../utils/tv'

import DashboardScreen from '../screens/parent/DashboardScreen'
import ParentPlaylistsScreen from '../screens/parent/ParentPlaylistsScreen'
import VideoLibraryScreen from '../screens/parent/VideoLibraryScreen'
import AccountScreen from '../screens/parent/AccountScreen'

type ParentTabParamList = {
  Home: undefined
  Playlists: undefined
  Videos: undefined
  Account: undefined
}

const Tab = createBottomTabNavigator<ParentTabParamList>()

export default function ParentTabNavigator() {
  const auth = useContext(AuthContext)
  const childSession = useContext(ChildSessionContext)

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#ffffff' }} edges={['top']}>
      <View
        style={{
          minHeight: 54,
          paddingHorizontal: 16,
          paddingVertical: 8,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottomWidth: 1,
          borderBottomColor: '#f1f5f9',
          backgroundColor: '#ffffff',
        }}
      >
        <Logo size="sm" subtitle="Parent" />
        <TvFocusable
          accessibilityRole="button"
          focusColor={TV_THEME.brandBlue}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => {
            auth?.lockParentMode()
            void childSession?.clear()
          }}
          style={{
            borderWidth: 1,
            borderColor: '#bae6fd',
            backgroundColor: '#f0f9ff',
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
        >
          <Text style={{ color: '#1c90d8', fontWeight: '700', fontSize: 12 }}>Mode enfant</Text>
        </TvFocusable>
      </View>
      <Tab.Navigator
        tabBar={(props) => <ParentTabBar {...props} />}
        screenOptions={{
          headerShown: false,
        }}
      >
        <Tab.Screen
          name="Home"
          component={DashboardScreen}
          options={{
            title: 'Accueil',
            tabBarAccessibilityLabel: 'Accueil',
          }}
        />
        <Tab.Screen
          name="Playlists"
          component={ParentPlaylistsScreen}
          options={{
            title: 'Playlists',
            tabBarAccessibilityLabel: 'Playlists',
          }}
        />
        <Tab.Screen
          name="Videos"
          component={VideoLibraryScreen}
          options={{
            title: 'Vidéos',
            tabBarAccessibilityLabel: 'Vidéos',
          }}
        />
        <Tab.Screen
          name="Account"
          component={AccountScreen}
          options={{
            title: 'Compte',
            tabBarAccessibilityLabel: 'Compte',
          }}
        />
      </Tab.Navigator>
    </SafeAreaView>
  )
}
