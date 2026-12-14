import { markUserInteraction } from './src/api'
import React, { Component, useEffect } from 'react'
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native'
import { StatusBar } from 'expo-status-bar'
import { Alert, Linking, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AuthContext, useAuthState } from './src/hooks/useAuth'
import { ChildSessionContext, useChildSessionState } from './src/hooks/useChildSession'
import { TvFocusable } from './src/components/TvFocusable'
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

interface BoundaryState {
  hasError: boolean
  message: string
}

class RootErrorBoundary extends Component<{ children: React.ReactNode }, BoundaryState> {
  state: BoundaryState = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Une erreur inattendue est survenue.',
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' })
  }

  render() {
    if (this.state.hasError) {
      const isTV = isTVDevice()
      return (
        <View style={[boundaryStyles.container, isTV && boundaryStyles.tvContainer]}>
          <Text style={boundaryStyles.emoji}>⚠️</Text>
          <Text style={[boundaryStyles.title, isTV && boundaryStyles.tvTitle]}>
            Oups, quelque chose s&apos;est interrompu
          </Text>
          <Text style={[boundaryStyles.desc, isTV && boundaryStyles.tvDesc]}>
            {this.state.message}
          </Text>
          <TvFocusable
            onPress={this.handleReset}
            hasTVPreferredFocus
            focusColor={TV_THEME.gold}
            style={boundaryStyles.btn}
          >
            <Text style={boundaryStyles.btnText}>↻ Reprendre</Text>
          </TvFocusable>
        </View>
      )
    }
    return this.props.children
  }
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
      <RootErrorBoundary>
        <NavigationContainer theme={isTV ? tvNavTheme : lightNavTheme}>
          <View style={{ flex: 1 }} onTouchStart={() => markUserInteraction()}>
            <Providers>
              <AppNavigator />
            </Providers>
          </View>
          <StatusBar style={isTV ? 'light' : 'dark'} />
        </NavigationContainer>
      </RootErrorBoundary>
    </SafeAreaProvider>
  )
}

const boundaryStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  tvContainer: {
    backgroundColor: TV_THEME.bg,
  },
  emoji: {
    fontSize: 48,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f172a',
    textAlign: 'center',
  },
  tvTitle: {
    fontSize: 26,
    color: TV_THEME.textPrimary,
  },
  desc: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    maxWidth: 480,
  },
  tvDesc: {
    fontSize: 16,
    color: TV_THEME.textSecondary,
  },
  btn: {
    marginTop: 8,
    backgroundColor: TV_THEME.brandBlue,
    paddingHorizontal: 24,
    paddingVertical: 13,
    borderRadius: 12,
  },
  btnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
})
