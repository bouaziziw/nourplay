import React, { useEffect } from 'react'
import { NavigationContainer, DefaultTheme } from '@react-navigation/native'
import { StatusBar } from 'expo-status-bar'
import { Alert, Linking } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AuthContext, useAuthState } from './src/hooks/useAuth'
import { ChildSessionContext, useChildSessionState } from './src/hooks/useChildSession'
import AppNavigator from './src/navigation/AppNavigator'

const navTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#ffffff',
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
  return (
    <SafeAreaProvider>
      <NavigationContainer theme={navTheme}>
        <Providers>
          <AppNavigator />
        </Providers>
        <StatusBar style="dark" />
      </NavigationContainer>
    </SafeAreaProvider>
  )
}
