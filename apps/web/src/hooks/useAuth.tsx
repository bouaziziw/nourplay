'use client'

import { syncHouseholdTimezone } from '../lib/householdTimezone'
import { createContext, useContext, useEffect, useState, useCallback, useRef, ReactNode } from 'react'
import { api, ApiError, setOnTokenUpdate, setParentToken, PARENT_LOCK_EVENT } from '../lib/api'

interface User {
  id: string
  email: string
  role: string
  locale: string
  weeklyDigestEnabled: boolean
  twoFactorEnabled: boolean
}

interface AuthState {
  user: User | null
  token: string | null
  loading: boolean
  parentModeUnlocked: boolean
}

interface AuthContext extends AuthState {
  /** The API could not be reached while restoring the session: the account is NOT signed out, retry instead of asking for a login. */
  sessionUnavailable: boolean
  login: (email: string, password: string) => Promise<{ requiresTwoFactor?: boolean; userId?: string }>
  logout: () => Promise<void>
  refreshToken: () => Promise<void>
  setToken: (token: string) => Promise<void>
  reloadUser: () => Promise<void>
  unlockParentMode: (password: string) => Promise<void>
  lockParentMode: () => void
}

const AuthCtx = createContext<AuthContext | null>(null)

/** Backoff between retries when the API is unreachable at startup / refresh. */
const TRANSIENT_RETRY_DELAYS_MS = [1000, 3000, 8000]

const PARENT_UNLOCKED_STORAGE_KEY = 'nourplay_parent_unlocked'

function isParentUnlockedStored(): boolean {
  try {
    return typeof window !== 'undefined' && sessionStorage.getItem(PARENT_UNLOCKED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => ({
    user: null,
    token: null,
    loading: true,
    parentModeUnlocked: isParentUnlockedStored(),
  }))
  const [sessionUnavailable, setSessionUnavailable] = useState(false)
  const refreshInFlight = useRef<Promise<void> | null>(null)

  const lastRefreshAtRef = useRef(0)

  /**
   * 'invalid'  → server rejected the session (4xx): logged out.
   * 'transient'→ network/5xx/429: state untouched, caller may retry. Never log out on these.
   */
  const loadUser = useCallback(async (token: string, skipRefreshRetry = false): Promise<'ok' | 'invalid' | 'transient'> => {
    try {
      const user = await api.users.me(token, skipRefreshRetry)
      setSessionUnavailable(false)
      setState(current => ({
        user,
        token,
        loading: false,
        parentModeUnlocked: current.parentModeUnlocked || isParentUnlockedStored(),
      }))
      return 'ok'
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
        setState({ user: null, token: null, loading: false, parentModeUnlocked: false })
        return 'invalid'
      }
      return 'transient'
    }
  }, [])

  const refreshToken = useCallback(() => {
    if (refreshInFlight.current) return refreshInFlight.current

    const refresh = (async () => {
      try {
        for (let attempt = 0; attempt <= TRANSIENT_RETRY_DELAYS_MS.length; attempt++) {
          const outcome = await api.auth.refreshSession()
          if (outcome.status === 'invalid') {
            setState({ user: null, token: null, loading: false, parentModeUnlocked: false })
            return
          }
          if (outcome.status === 'ok') {
            const result = await loadUser(outcome.accessToken, true)
            if (result !== 'transient') {
              lastRefreshAtRef.current = Date.now()
              return
            }
          }
          const delay = TRANSIENT_RETRY_DELAYS_MS[attempt]
          if (delay === undefined) break
          await new Promise(resolve => setTimeout(resolve, delay))
        }
        // Still unreachable: keep the current session (cookie is intact) and stop showing the
        // loading state; the online/visibility listeners below retry without a re-login.
        setSessionUnavailable(true)
        setState(current => ({ ...current, loading: false }))
      } catch {
        setSessionUnavailable(true)
        setState(current => ({ ...current, loading: false }))
      } finally {
        refreshInFlight.current = null
      }
    })()

    refreshInFlight.current = refresh
    return refresh
  }, [loadUser])

  useEffect(() => { refreshToken() }, [refreshToken])

  // Recover after offline periods, sleeping laptops and throttled background tabs.
  useEffect(() => {
    const maybeRefresh = () => {
      if (document.visibilityState === 'hidden') return
      const stale = Date.now() - lastRefreshAtRef.current > 8 * 60 * 1000
      if (!state.user || stale) void refreshToken()
    }
    window.addEventListener('online', maybeRefresh)
    document.addEventListener('visibilitychange', maybeRefresh)
    return () => {
      window.removeEventListener('online', maybeRefresh)
      document.removeEventListener('visibilitychange', maybeRefresh)
    }
  }, [state.user, refreshToken])

  useEffect(() => {
    setOnTokenUpdate((newToken: string) => {
      setState(current => current.token === newToken ? current : { ...current, token: newToken })
    })
    return () => setOnTokenUpdate(null)
  }, [])

  useEffect(() => {
    if (!state.token) return
    // Rafraîchir automatiquement le token après 10 minutes (durée de validité : 15 min)
    const timer = setTimeout(() => {
      void refreshToken()
    }, 10 * 60 * 1000)
    return () => clearTimeout(timer)
  }, [state.token, refreshToken])

  const login = async (email: string, password: string) => {
    const result = await api.auth.login({ email, password })
    if (result.requiresTwoFactor) return result
    try {
      sessionStorage.setItem(PARENT_UNLOCKED_STORAGE_KEY, '1')
    } catch {}
    if (result.accessToken) {
      await loadUser(result.accessToken)
      // The password was just typed: also obtain the parent token the API requires for history & co,
      // otherwise the first parent-only request after login is refused with a 403.
      await api.auth.verifyParentPassword(result.accessToken, password).catch(() => {})
      syncHouseholdTimezone(result.accessToken, password)
    }
    setState(current => ({ ...current, parentModeUnlocked: true }))
    return result
  }

  const logout = async () => {
    try {
      setParentToken(null)
      sessionStorage.removeItem(PARENT_UNLOCKED_STORAGE_KEY)
    } catch {}
    if (state.token) await api.auth.logout(state.token).catch(() => {})
    setState({ user: null, token: null, loading: false, parentModeUnlocked: false })
  }

  const setToken = useCallback(async (token: string) => {
    await loadUser(token)
  }, [loadUser])

  const reloadUser = useCallback(async () => {
    if (state.token) {
      await loadUser(state.token)
    }
  }, [state.token, loadUser])

  const unlockParentMode = useCallback(async (passwordOrPin: string) => {
    let currentToken = state.token
    if (!currentToken) {
      const session = await api.auth.refresh().catch(() => null)
      if (session?.accessToken) {
        currentToken = session.accessToken
        await loadUser(currentToken)
      }
    }
    if (!currentToken) throw new Error('Vous devez être connecté pour déverrouiller le mode parent.')

    try {
      await api.auth.verifyParentPassword(currentToken, passwordOrPin)
    } catch (err) {
      const isIncorrect = err instanceof ApiError && err.status === 401 && (
        err.message === 'Mot de passe ou code PIN incorrect' ||
        err.message === 'Mot de passe incorrect' ||
        err.message === 'Code PIN incorrect'
      )
      if (err instanceof ApiError && err.status === 401 && !isIncorrect) {
        const session = await api.auth.refresh().catch(() => null)
        if (session?.accessToken) {
          await loadUser(session.accessToken)
          await api.auth.verifyParentPassword(session.accessToken, passwordOrPin)
          syncHouseholdTimezone(session.accessToken, passwordOrPin)
          try {
            sessionStorage.setItem(PARENT_UNLOCKED_STORAGE_KEY, '1')
          } catch {}
          setState(current => ({ ...current, parentModeUnlocked: true }))
          return
        }
      }
      throw err
    }
    syncHouseholdTimezone(currentToken, passwordOrPin)
    try {
      sessionStorage.setItem(PARENT_UNLOCKED_STORAGE_KEY, '1')
    } catch {}
    setState(current => ({ ...current, parentModeUnlocked: true }))
  }, [state.token, loadUser])

  const lockParentMode = useCallback(() => {
    setParentToken(null)
    try {
      sessionStorage.removeItem(PARENT_UNLOCKED_STORAGE_KEY)
    } catch {}
    setState(current => ({ ...current, parentModeUnlocked: false }))
  }, [])

  // Le serveur a refuse l'acces parent (jeton expire) : on reverrouille l'interface.
  useEffect(() => {
    window.addEventListener(PARENT_LOCK_EVENT, lockParentMode)
    return () => window.removeEventListener(PARENT_LOCK_EVENT, lockParentMode)
  }, [lockParentMode])

  return (
    <AuthCtx.Provider value={{ ...state, sessionUnavailable, login, logout, refreshToken, setToken, reloadUser, unlockParentMode, lockParentMode }}>
      {children}
    </AuthCtx.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthCtx)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
