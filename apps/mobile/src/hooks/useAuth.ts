import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import {
  api,
  REFRESH_KEY,
  refreshMobileAccessToken,
  setMobileAuthCallbacks,
  TOKEN_KEY,
} from '../api'
import { isJwtExpiringSoon } from '../utils/token'

interface User {
  id: string
  email: string
  role: string
  locale: string
}

interface AuthState {
  user: User | null
  token: string | null
  loading: boolean
  parentModeUnlocked: boolean
}

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<{ requiresTwoFactor?: boolean; userId?: string }>
  loginWith2fa: (userId: string, code: string) => Promise<void>
  loginWithMagicLink: (token: string) => Promise<void>
  logout: () => Promise<void>
  unlockParentMode: (password: string) => Promise<void>
  lockParentMode: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

export function useAuthState() {
  const [state, setState] = useState<AuthState>({
    user: null, token: null, loading: true, parentModeUnlocked: false,
  })

  const refreshSession = useCallback(async (): Promise<string | null> => {
    return refreshMobileAccessToken()
  }, [])

  useEffect(() => {
    setMobileAuthCallbacks({
      onTokenUpdate: (newToken: string) => {
        setState(current => (current.token === newToken ? current : { ...current, token: newToken }))
      },
      onSessionExpired: () => {
        setState({ user: null, token: null, loading: false, parentModeUnlocked: false })
      },
    })
    return () => setMobileAuthCallbacks(null)
  }, [])

  // Proactively refresh before the 15-minute access token expires and when returning from background
  useEffect(() => {
    if (!state.token) return
    const interval = setInterval(() => {
      void refreshSession()
    }, 10 * 60 * 1000)

    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active' && state.token && isJwtExpiringSoon(state.token, 120)) {
        void refreshSession()
      }
    })

    return () => {
      clearInterval(interval)
      subscription.remove()
    }
  }, [state.token, refreshSession])

  const loadUser = useCallback(async (token: string) => {
    try {
      const user = await api.users.me(token)
      await SecureStore.setItemAsync(TOKEN_KEY, token)
      setState({ user, token, loading: false, parentModeUnlocked: false })
    } catch {
      // If access token expired, attempt automatic silent refresh before giving up
      const newToken = await refreshSession()
      if (newToken) {
        try {
          const user = await api.users.me(newToken)
          setState({ user, token: newToken, loading: false, parentModeUnlocked: false })
          return
        } catch {
          // Fall through to logout
        }
      }
      await SecureStore.deleteItemAsync(TOKEN_KEY)
      await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
      setState({ user: null, token: null, loading: false, parentModeUnlocked: false })
    }
  }, [refreshSession])

  // Restore token on app launch
  useEffect(() => {
    SecureStore.getItemAsync(TOKEN_KEY)
      .then(async token => {
        if (token) {
          await loadUser(token)
        } else {
          // Try refresh token if access token not present
          const refreshedToken = await refreshSession()
          if (refreshedToken) {
            await loadUser(refreshedToken)
          } else {
            setState(s => ({ ...s, loading: false }))
          }
        }
      })
      .catch(() => setState(s => ({ ...s, loading: false })))
  }, [loadUser, refreshSession])

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.auth.login({ email, password })
    if (result.refreshToken) {
      await SecureStore.setItemAsync(REFRESH_KEY, result.refreshToken)
    }
    if (result.accessToken) await loadUser(result.accessToken)
    return result
  }, [loadUser])

  const loginWith2fa = useCallback(async (userId: string, code: string) => {
    const result = await api.auth.loginWith2fa({ userId, code })
    if (result.refreshToken) {
      await SecureStore.setItemAsync(REFRESH_KEY, result.refreshToken)
    }
    await loadUser(result.accessToken)
  }, [loadUser])

  const loginWithMagicLink = useCallback(async (token: string) => {
    const result = await api.auth.verifyMagicLink(token)
    if (result.refreshToken) {
      await SecureStore.setItemAsync(REFRESH_KEY, result.refreshToken)
    }
    await loadUser(result.accessToken)
  }, [loadUser])

  const logout = useCallback(async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY)
    await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
    setState({ user: null, token: null, loading: false, parentModeUnlocked: false })
  }, [])

  const unlockParentMode = useCallback(async (password: string) => {
    let currentToken = state.token
    if (!currentToken) {
      currentToken = await refreshSession()
    }
    if (!currentToken) throw new Error('Vous devez être connecté pour déverrouiller le mode parent.')

    await api.auth.verifyParentPassword(currentToken, password)
    setState(current => ({
      ...current,
      token: current.token ?? currentToken,
      parentModeUnlocked: true,
    }))
  }, [state.token, refreshSession])

  const lockParentMode = useCallback(() => {
    setState(current => ({ ...current, parentModeUnlocked: false }))
  }, [])

  return { state, login, loginWith2fa, loginWithMagicLink, logout, unlockParentMode, lockParentMode }
}
