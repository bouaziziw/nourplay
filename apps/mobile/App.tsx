import React, { useEffect } from 'react'
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native'
import { StatusBar } from 'expo-status-bar'
import { Alert, Linking } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AuthContext, useAuthState } from './src/hooks/useAuth'
import { ChildSessionContext, useChildSessionState } from './src/hooks/useChildSession'
import AppNavigator from './src/navigation/AppNavigator'
import { isTVDevice, TV_THEME } from './src/utils/tv'

const lightNavTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#ffffff',
  },
}

const tvNavTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: TV_THEME.bg,
    card: TV_THEME.bgElevated,
    text: TV_THEME.textPrimary,
    border: TV_THEME.border,
  },
}

function Providers({ children }: { children: React.ReactNode }) {
  const { state, login, loginWith2fa, loginWithMagicLink, logout, unlockParentMode, lockParentMode } = useAuthState()
  const childSession = useChildSessionState()
  const handleLogout = async () => {
    await logout()
    await childSession.clear()
  }

  useEffect(() => {
    const handleUrl = async (url: string | null | undefined) => {
      if (!url) return
      try {
        const parsed = new URL(url)
        const token = parsed.searchParams.get('token')
        if (token && url.includes('magic-link')) {
          await loginWithMagicLink(token)
        }
      } catch {
        Alert.alert('Lien invalide', 'Ce lien de connexion est invalide ou a expiré.')
      }
    }

    void Linking.getInitialURL().then(handleUrl)
    const sub = Linking.addEventListener('url', event => {
      void handleUrl(event.url)
    })
    return () => sub.remove()
  }, [loginWithMagicLink])

  return (
    <AuthContext.Provider value={{ ...state, login, loginWith2fa, loginWithMagicLink, logout: handleLogout, unlockParentMode, lockParentMode }}>
      <ChildSessionContext.Provider value={childSession}>
        {children}
      </ChildSessionContext.Provider>
    </AuthContext.Provider>
  )
}

export default function App() {
  const isTV = isTVDevice()
  return (
    <SafeAreaProvider>
      <NavigationContainer theme={isTV ? tvNavTheme : lightNavTheme}>
        <Providers>
          <AppNavigator />
        </Providers>
        <StatusBar style={isTV ? 'light' : 'dark'} />
      </NavigationContainer>
    </SafeAreaProvider>
  )
}
