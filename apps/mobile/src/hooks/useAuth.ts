import { syncHouseholdTimezone } from '../utils/householdTimezone'
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import {
  api,
  onParentLockRequired,
  setParentToken,
  REFRESH_KEY,
  refreshMobileAccessToken,
  invalidateMobileSession,
  refreshDetached,
  setMobileAuthCallbacks,
  TOKEN_KEY,
  USER_KEY,
  ApiError,
} from '../api'
import { isJwtExpiringSoon } from '../utils/token'
import { releasePushToken } from './usePushNotifications'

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

  const readCachedUser = useCallback(async (): Promise<User | null> => {
    try {
      const raw = await SecureStore.getItemAsync(USER_KEY)
      const parsed = raw ? (JSON.parse(raw) as User) : null
      return parsed && typeof parsed.id === 'string' ? parsed : null
    } catch {
      return null
    }
  }, [])

  const clearSession = useCallback(async () => {
    // Synchronous, before any await: a refresh already in flight can no longer write tokens back.
    invalidateMobileSession()
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {})
    await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
    await SecureStore.deleteItemAsync(USER_KEY).catch(() => {})
    setParentToken(null)
    setState({ user: null, token: null, loading: false, parentModeUnlocked: false })
  }, [])

  const loadUser = useCallback(async (token: string) => {
    try {
      const user = await api.users.me(token)
      await SecureStore.setItemAsync(TOKEN_KEY, token)
      await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user)).catch(() => {})
      setState(current => ({ user, token, loading: false, parentModeUnlocked: current.parentModeUnlocked }))
    } catch (err) {
      // api.request already tried a silent refresh on 401. Only a definitive rejection ends the
      // session; offline / 5xx keeps stored credentials and the cached profile.
      const definitive = err instanceof ApiError && (err.status === 401 || err.status === 403)
      if (definitive) {
        await clearSession()
        return
      }
      const cached = await readCachedUser()
      setState(current => ({
        user: current.user ?? cached,
        token: current.token ?? token,
        loading: false,
        parentModeUnlocked: current.parentModeUnlocked,
      }))
    }
  }, [clearSession, readCachedUser])

  // Restore session on app launch (and retry when returning to the foreground while unverified).
  const restoreSession = useCallback(async () => {
    try {
      const [token, refreshToken] = await Promise.all([
        SecureStore.getItemAsync(TOKEN_KEY),
        SecureStore.getItemAsync(REFRESH_KEY),
      ])
      if (!token && !refreshToken) {
        setState(s => ({ ...s, loading: false }))
        return
      }
      // Optimistic hydration from the cached profile: no logged-out flash, works offline.
      const cached = await readCachedUser()
      if (cached) {
        setState(s => (s.user ? s : { user: cached, token: token ?? null, loading: false, parentModeUnlocked: false }))
      }
      let active = token
      if (!active || isJwtExpiringSoon(active, 0)) {
        active = await refreshSession()
        if (!active) {
          // null = rejected (callbacks already cleared state) or transient (credentials kept).
          const stillHasCreds = await SecureStore.getItemAsync(REFRESH_KEY)
          if (stillHasCreds) setState(s => ({ ...s, loading: false }))
          return
        }
      }
      await loadUser(active)
    } catch {
      setState(s => ({ ...s, loading: false }))
    }
  }, [loadUser, refreshSession, readCachedUser])

  useEffect(() => {
    void restoreSession()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && !state.token) void restoreSession()
    })
    return () => sub.remove()
  }, [state.token, restoreSession])

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.auth.login({ email, password })
    invalidateMobileSession()
    if (result.refreshToken) {
      await SecureStore.setItemAsync(REFRESH_KEY, result.refreshToken)
    }
    if (result.accessToken) {
      await loadUser(result.accessToken)
      // Password just typed: get the parent token the API requires for history & co (else a 403 on first use).
      await api.auth.verifyParentPassword(result.accessToken, password).catch(() => {})
      syncHouseholdTimezone(result.accessToken, password)
    }
    return result
  }, [loadUser])

  const loginWith2fa = useCallback(async (userId: string, code: string) => {
    const result = await api.auth.loginWith2fa({ userId, code })
    invalidateMobileSession()
    if (result.refreshToken) {
      await SecureStore.setItemAsync(REFRESH_KEY, result.refreshToken)
    }
    await loadUser(result.accessToken)
  }, [loadUser])

  const loginWithMagicLink = useCallback(async (token: string) => {
    const result = await api.auth.verifyMagicLink(token)
    invalidateMobileSession()
    if (result.refreshToken) {
      await SecureStore.setItemAsync(REFRESH_KEY, result.refreshToken)
    }
    await loadUser(result.accessToken)
  }, [loadUser])

  const logout = useCallback(async () => {
    // Snapshot of the outgoing session, taken before anything is cleared.
    const accessAtLogout = state.token
    const refreshAtLogout = await SecureStore.getItemAsync(REFRESH_KEY).catch(() => null)
    // 1) End the session now (invalidates pending refreshes synchronously, clears local credentials).
    await clearSession()
    // 2) Stop pushing to this device. Needs no account credentials and is retried on next launch if offline.
    await releasePushToken().catch(() => {})
    // 3) Revoke the refresh token server-side from the snapshot. An expired access token is renewed with an
    //    isolated refresh that never touches the live (already signed-out) session.
    let access = accessAtLogout
    let refresh = refreshAtLogout
    if (refresh && (!access || isJwtExpiringSoon(access, 30))) {
      const renewed = await refreshDetached(refresh)
      if (renewed) {
        access = renewed.accessToken
        refresh = renewed.refreshToken
      }
    }
    if (access && refresh) await api.auth.logout(access, refresh).catch(() => {})
  }, [clearSession, state.token])

  const unlockParentMode = useCallback(async (password: string) => {
    let currentToken = state.token
    if (!currentToken) {
      currentToken = await refreshSession()
    }
    if (!currentToken) throw new Error('Vous devez être connecté pour déverrouiller le mode parent.')

    await api.auth.verifyParentPassword(currentToken, password)
    syncHouseholdTimezone(currentToken, password)
    setState(current => ({
      ...current,
      token: current.token ?? currentToken,
      parentModeUnlocked: true,
    }))
  }, [state.token, refreshSession])

  const lockParentMode = useCallback(() => {
    setParentToken(null)
    setState(current => ({ ...current, parentModeUnlocked: false }))
  }, [])

  // Le serveur a refuse l'acces parent (jeton expire) : on reverrouille l'interface.
  useEffect(() => onParentLockRequired(lockParentMode), [lockParentMode])

  return { state, login, loginWith2fa, loginWithMagicLink, logout, unlockParentMode, lockParentMode }
}
