import React, { useContext } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { AuthContext } from '../hooks/useAuth'
import { ChildSessionContext } from '../hooks/useChildSession'
import { ChildRealtimeBridge, ChildBlockedView } from '../components/ChildRealtime'
import { usePushNotifications } from '../hooks/usePushNotifications'
import { TvFocusable } from '../components/TvFocusable'
import { isTVDevice, TV_THEME } from '../utils/tv'

// Auth screens
import LoginScreen from '../screens/LoginScreen'
import RegisterScreen from '../screens/RegisterScreen'
import ForgotPasswordScreen from '../screens/ForgotPasswordScreen'
import MagicLinkScreen from '../screens/MagicLinkScreen'
import TwoFactorScreen from '../screens/TwoFactorScreen'

// Child screens
import ProfileSelectorScreen from '../screens/child/ProfileSelectorScreen'
import ChildPlaylistsScreen from '../screens/child/PlaylistsScreen'
import ChildPlaylistDetailScreen from '../screens/child/PlaylistDetailScreen'
import WatchScreen from '../screens/child/WatchScreen'

// Parent navigator & screens
import ParentTabNavigator from './ParentTabNavigator'
import ParentPlaylistDetailScreen from '../screens/parent/ParentPlaylistDetailScreen'
import ParentPlaylistEditScreen from '../screens/parent/ParentPlaylistEditScreen'
import ParentProfileEditScreen from '../screens/parent/ParentProfileEditScreen'
import { useHouseholdTimezone } from '../hooks/useHouseholdTimezone'

export type RootStackParamList = {
  Login: undefined
  Register: undefined
  ForgotPassword: { email?: string } | undefined
  MagicLink: { email?: string } | undefined
  TwoFactor: { userId: string }
  ProfileSelector: { unlockParent?: boolean } | undefined
  ChildPlaylists: undefined
  ChildPlaylistDetail: { playlistId: string; playlistName: string }
  Watch: { videoId: string; playlistId?: string; fallbackVideo?: { id: string; title: string; embedUrl: string; thumbnailUrl: string | null; durationSec: number | null; language: string | null; ageRating: string } }
  ParentTabs: undefined
  ParentPlaylistDetail: { playlistId: string; playlistName: string }
  ParentPlaylistEdit: {
    playlistId?: string
    playlistName?: string
    importJobId?: string
    importResult?: {
      imported: number
      pending: number
      skipped: number
      queueFailed: number
    }
  } | undefined
  ParentProfileEdit: { profileId?: string; displayName?: string } | undefined
}

const Stack = createNativeStackNavigator<RootStackParamList>()

export default function AppNavigator() {
  const auth = useContext(AuthContext)
  const childCtx = useContext(ChildSessionContext)

  usePushNotifications(auth?.token ?? null)
  // Only from the unlocked parent area: a child session must not be able to change the household zone.
  useHouseholdTimezone(auth?.parentModeUnlocked ? auth.token : null)

  if (!auth || !childCtx) return null

  if (auth.loading || !childCtx.hydrated) {
    const isTVLoading = isTVDevice()
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: isTVLoading ? TV_THEME.bg : '#ffffff',
        }}
      >
        <ActivityIndicator size="large" color={isTVLoading ? TV_THEME.accent : '#1c90d8'} />
      </View>
    )
  }

  const isTV = isTVDevice()
  const inChildMode = Boolean(auth.token) && !auth.parentModeUnlocked && Boolean(childCtx.session)

  // A parent paused viewing: unmount the child navigator (stops playback) until server state says otherwise.
  if (inChildMode && childCtx.session?.isViewingBlocked) {
    return (
      <>
        <ChildRealtimeBridge />
        <ChildBlockedView />
      </>
    )
  }

  const navigationKey = !auth.token
    ? 'auth'
    : auth.parentModeUnlocked
      ? 'parent'
      : 'child'

  return (
    <>
      {inChildMode ? <ChildRealtimeBridge /> : null}
      <Stack.Navigator
        key={navigationKey}
        initialRouteName={
          !auth.token
            ? 'Login'
            : auth.parentModeUnlocked
              ? 'ParentTabs'
              : childCtx.session
                ? 'ChildPlaylists'
                : 'ProfileSelector'
        }
        screenOptions={{
          headerShown: false,
          headerStyle: { backgroundColor: isTV ? TV_THEME.bg : '#ffffff' },
          headerTintColor: isTV ? TV_THEME.textPrimary : '#000000',
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: isTV ? TV_THEME.bg : '#ffffff' },
        }}
      >
        {!auth.token ? (
          // ── Auth stack ─────────────────────────────────────────────────────────
          <>
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
            <Stack.Screen name="MagicLink" component={MagicLinkScreen} />
            <Stack.Screen name="TwoFactor" component={TwoFactorScreen} />
          </>
        ) : auth.parentModeUnlocked ? (
          // ── Parent stack (unlocked with account password) ───────────────────────
          <>
            <Stack.Screen name="ParentTabs" component={ParentTabNavigator} />
            <Stack.Screen
              name="ParentPlaylistDetail"
              component={ParentPlaylistDetailScreen}
              options={{
                headerShown: true,
                headerTitle: 'Playlist',
                headerBackTitle: 'Retour',
                headerRight: () => <LockParentModeAction />,
              }}
            />
            <Stack.Screen
              name="ParentPlaylistEdit"
              component={ParentPlaylistEditScreen}
              options={({ route }) => ({
                headerShown: true,
                headerTitle: route.params?.playlistId ? 'Modifier la playlist' : 'Nouvelle playlist',
                headerBackTitle: 'Retour',
                headerRight: () => <LockParentModeAction />,
              })}
            />
            <Stack.Screen
              name="ParentProfileEdit"
              component={ParentProfileEditScreen}
              options={({ route }) => ({
                headerShown: true,
                headerTitle: route.params?.profileId ? 'Modifier le profil' : 'Nouveau profil',
                headerBackTitle: 'Retour',
                headerRight: () => <LockParentModeAction />,
              })}
            />
          </>
        ) : (
          // ── Child stack (active child session) ─────────────────────────────────
          <>
            <Stack.Screen name="ProfileSelector" component={ProfileSelectorScreen} />
            <Stack.Screen name="ChildPlaylists" component={ChildPlaylistsScreen} />
            <Stack.Screen name="ChildPlaylistDetail" component={ChildPlaylistDetailScreen} />
            <Stack.Screen name="Watch" component={WatchScreen} />
          </>
        )}
      </Stack.Navigator>
    </>
  )
}

function LockParentModeAction() {
  const auth = useContext(AuthContext)
  const childSession = useContext(ChildSessionContext)
  return (
    <TvFocusable
      onPress={() => {
        auth?.lockParentMode()
        void childSession?.clear()
      }}
      focusColor={TV_THEME.focusAccent}
      style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
    >
      <Text style={{ color: '#1c90d8', fontWeight: '700', fontSize: 13 }}>Verrouiller</Text>
    </TvFocusable>
  )
}
