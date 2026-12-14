import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import { classifyRefreshStatus, normalizeApiErrorMessage, shouldAttemptTokenRefresh } from './utils/token'
import { cachedGet, invalidateRequestCache, isCacheablePath } from './utils/requestCache'

export const TOKEN_KEY = 'nourplay_access_token'
export const USER_KEY = 'nourplay_user'
export const REFRESH_KEY = 'nourplay_refresh_token'

const metroHost = Constants.expoConfig?.hostUri?.replace(/:\d+$/, '')
export const API_URL = process.env.EXPO_PUBLIC_API_URL
  || (metroHost ? `http://${metroHost}:4000/api/v1` : 'http://localhost:4000/api/v1')

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public reason?: string) {
    super(message)
    this.name = 'ApiError'
  }
}

let activeRefreshPromise: Promise<string | null> | null = null
// Incremented on every logout: a refresh that started before it must not write credentials back.
let sessionGeneration = 0
let activeRefreshController: AbortController | null = null
let onTokenUpdateCallback: ((token: string) => void) | null = null
let onSessionExpiredCallback: (() => void) | null = null

export function setMobileAuthCallbacks(callbacks: {
  onTokenUpdate?: (token: string) => void
  onSessionExpired?: () => void
} | null) {
  onTokenUpdateCallback = callbacks?.onTokenUpdate ?? null
  onSessionExpiredCallback = callbacks?.onSessionExpired ?? null
}

/**
 * One-off refresh for the cleanup of a session that was just ended (push unregistration, server logout).
 * Works on a credentials snapshot only: no SecureStore write, no auth callback, never touches the live
 * session, so it cannot bring a signed-out account back.
 */
export async function refreshDetached(refreshToken: string): Promise<{ accessToken: string; refreshToken: string } | null> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Cookie: `refresh_token=${refreshToken}`, 'X-Refresh-Token': refreshToken },
      body: JSON.stringify({ refreshToken }),
    })
    if (!res.ok) return null
    const data = await res.json().catch(() => null) as { accessToken?: string; refreshToken?: string } | null
    return data?.accessToken ? { accessToken: data.accessToken, refreshToken: data.refreshToken ?? refreshToken } : null
  } catch {
    return null
  } finally {
    clearTimeout(timeoutId)
  }
}

/**
 * Ends the current session for refresh purposes: any in-flight refresh is aborted and its result is
 * discarded, so a slow response can no longer restore tokens after the user logged out.
 */
export function invalidateMobileSession(): void {
  sessionGeneration += 1
  activeRefreshController?.abort()
  activeRefreshController = null
  activeRefreshPromise = null
}

/**
 * Performs a single-flight refresh token rotation shared across all API calls,
 * background timers, and foreground app resumes.
 */
export async function refreshMobileAccessToken(): Promise<string | null> {
  if (activeRefreshPromise) return activeRefreshPromise
  const generation = sessionGeneration
  const stale = () => generation !== sessionGeneration
  let promise!: Promise<string | null>
  promise = (async () => {
    try {
      const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY)
      if (!refreshToken) {
        await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {})
        onSessionExpiredCallback?.()
        return null
      }

      const controller = new AbortController()
      activeRefreshController = controller
      const timeoutId = setTimeout(() => controller.abort(), 15000)
      let res: Response
      try {
        res = await fetch(`${API_URL}/auth/refresh`, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Cookie: `refresh_token=${refreshToken}`,
            'X-Refresh-Token': refreshToken,
          },
          body: JSON.stringify({ refreshToken }),
        })
      } finally {
        clearTimeout(timeoutId)
      }

      if (stale()) return null
      const kind = classifyRefreshStatus(res.status)
      if (kind === 'transient') {
        // Server hiccup / rate limit: keep credentials, the session is still valid.
        return null
      }
      if (kind === 'invalid') {
        await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {})
        await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
        await SecureStore.deleteItemAsync(USER_KEY).catch(() => {})
        onSessionExpiredCallback?.()
        return null
      }

      const data = await res.json().catch(() => null) as { accessToken?: string; refreshToken?: string } | null
      // The user logged out while the request was in flight: drop the new tokens, restore nothing.
      if (stale()) return null
      if (!data?.accessToken) {
        await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {})
        await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
        onSessionExpiredCallback?.()
        return null
      }

      await SecureStore.setItemAsync(TOKEN_KEY, data.accessToken)
      if (data.refreshToken) {
        await SecureStore.setItemAsync(REFRESH_KEY, data.refreshToken)
      }
      // The writes above are asynchronous: a logout that landed meanwhile has already cleared storage, so
      // take back what was just written and tell nobody. Without this a late write could restore the account.
      if (stale()) {
        await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {})
        await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
        return null
      }
      onTokenUpdateCallback?.(data.accessToken)
      return data.accessToken
    } catch {
      return null
    } finally {
      if (activeRefreshPromise === promise) {
        activeRefreshPromise = null
        activeRefreshController = null
      }
    }
  })()
  activeRefreshPromise = promise
  return promise
}

function getHeaderValue(headers: RequestInit['headers'], name: string): string | undefined {
  if (!headers) return undefined
  const lower = name.toLowerCase()
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(name) ?? undefined
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === lower)
    return found?.[1]
  }
  const record = headers as Record<string, string>
  const entry = Object.entries(record).find(([k]) => k.toLowerCase() === lower)
  return entry?.[1]
}

async function request<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  isRetry = false,
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  if (method !== 'GET') {
    try {
      return await requestNetwork<T>(path, init, isRetry)
    } finally {
      invalidateRequestCache()
    }
  }
  if (isRetry || init.signal || !isCacheablePath(path)) return requestNetwork<T>(path, init, isRetry)
  const auth = getHeaderValue(init.headers, 'Authorization') ?? ''
  return cachedGet<T>(`${auth}|${path}`, () => requestNetwork<T>(path, init, isRetry))
}

async function requestNetwork<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  isRetry = false,
): Promise<T> {
  const { timeoutMs = 15000, ...fetchInit } = init
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...fetchInit,
      signal: fetchInit.signal ?? controller.signal,
      headers: { 'Content-Type': 'application/json', ...fetchInit.headers },
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({})) as { message?: string | string[]; code?: string; reason?: string }
      const msg = normalizeApiErrorMessage(res.status, body.message, res.statusText)
      const authHeader = getHeaderValue(fetchInit.headers, 'Authorization')
      const hasBearer = Boolean(authHeader?.startsWith('Bearer '))

      if (!isRetry && shouldAttemptTokenRefresh(res.status, path, hasBearer, msg)) {
        const newToken = await refreshMobileAccessToken()
        if (newToken) {
          const nextHeaders = {
            ...(fetchInit.headers as Record<string, string> | undefined),
            Authorization: `Bearer ${newToken}`,
          }
          return request<T>(path, { ...init, headers: nextHeaders }, true)
        }
      }

      if (res.status === 403 && body.code === 'PARENT_UNLOCK_REQUIRED') {
        parentToken = null
        parentLockListeners.forEach((cb) => cb())
      }
      throw new ApiError(res.status, msg, body.code, body.reason)
    }
    // Sliding renewal: the API re-issues the parent token while the parent is active.
    const renewedParentToken = res.headers.get('X-Parent-Token')
    if (renewedParentToken) parentToken = renewedParentToken
    if (res.status === 204) return undefined as T
    return res.json() as Promise<T>
  } finally {
    clearTimeout(timeoutId)
  }
}

// -- Jeton "mode parent" (exige par l'API pour l'historique)
let parentToken: string | null = null
const parentLockListeners = new Set<() => void>()

export function setParentToken(token: string | null) {
  parentToken = token
}

/** Appele quand le serveur refuse l'acces parent (jeton absent ou expire). */
export function onParentLockRequired(cb: () => void): () => void {
  parentLockListeners.add(cb)
  return () => {
    parentLockListeners.delete(cb)
  }
}

// Le serveur ne renouvelle le deverrouillage parent que pour une interaction recente de l'utilisateur,
// jamais pour du polling en arriere-plan (sinon un appareil laisse deverrouille le resterait indefiniment).
export const PARENT_ACTIVITY_WINDOW_MS = 5 * 60 * 1000
let lastInteractionAt = 0

export function markUserInteraction(now = Date.now()): void {
  lastInteractionAt = now
}

export function hasRecentUserInteraction(now = Date.now(), windowMs = PARENT_ACTIVITY_WINDOW_MS): boolean {
  return lastInteractionAt > 0 && now - lastInteractionAt <= windowMs
}

function bearer(token: string): { headers: Record<string, string> } {
  const activity: Record<string, string> = parentToken && hasRecentUserInteraction() ? { 'X-Parent-Activity': '1' } : {}
  return {
    headers: { Authorization: `Bearer ${token}`, ...(parentToken ? { 'X-Parent-Token': parentToken } : {}), ...activity },
  }
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ProfileSummary {
  id: string
  displayName: string
  ageGroup: string
  avatarKey: string | null
  birthYear: number | null
  dailyLimitMin: number | null
  sessionLimitMin: number | null
  viewingSchedule: Record<string, string[]> | null
  isViewingBlocked?: boolean
  /** Règle serveur « peut regarder maintenant ? » (pause, plages horaires, coucher) ; null = autorisé. */
  viewingDenial?: 'BLOCKED' | 'OUTSIDE_SCHEDULE' | 'BEDTIME' | 'DAILY_LIMIT' | null
  searchDisabled?: boolean
  bedtimeStart?: string | null
  bedtimeEnd?: string | null
  breakIntervalMin?: number | null
  breakDurationMin?: number | null
  createdAt: string
}

export interface NotificationPreference {
  eventType: string
  inAppEnabled: boolean
  emailEnabled: boolean
  pushEnabled: boolean
  frequency: 'INSTANT' | 'DAILY' | 'WEEKLY'
}

export interface TvSessionInfo {
  id: string
  pairingCode: string
  deviceName: string
  status: string
  currentVideoId: string | null
  queue: Array<{ videoId: string; title: string; embedUrl: string; thumbnailUrl?: string | null }>
  playbackState?: { playing?: boolean; positionSec?: number; volume?: number; muted?: boolean } | null
  expiresAt: string
}

export interface ParentHistoryStats {
  days: number
  totalWatchedSec: number
  totalViews: number
  watchTimeByDay: Array<{ date: string; watchedSec: number }>
  byProfile: Array<{ profile: { id: string; displayName: string }; views: number; watchedSec: number }>
  topVideos: Array<{
    video: { id: string; title: string; channelName?: string | null; thumbnailUrl: string | null }
    watchCount: number
    totalWatchedSec: number
  }>
}

export interface VideoSummary {
  id: string
  title: string
  thumbnailUrl: string | null
  embedUrl: string
  durationSec: number | null
  language: string | null
  ageRating: string
  validationStatus?: string
  submitterApprovedAt?: string | null
}

export interface PlaylistVideo {
  id: string
  position: number
  video: VideoSummary
}

export interface PlaylistImportErrorItem {
  externalId: string
  title?: string
  reason: string
}

export interface PlaylistImportJob {
  id: string
  playlistId: string
  externalUrl: string
  sourceSlug?: string | null
  status: 'QUEUED' | 'PROCESSING' | 'PAUSED' | 'CANCELLED' | 'COMPLETED' | 'FAILED'
  totalVideos: number
  processedVideos: number
  importedVideos: number
  skippedVideos: number
  duplicateVideos: number
  failedVideos: number
  batchSize: number
  errors?: PlaylistImportErrorItem[] | null
  lastError?: string | null
  createdAt: string
  updatedAt: string
  completedAt?: string | null
}

export interface PlaylistDetail {
  id: string
  profileId?: string
  name: string
  description: string | null
  visibility: string
  targetAgeGroup: string[]
  languages: string[]
  shareToken?: string | null
  scheduledPublishAt: string | null
  createdAt: string
  _count?: { playlistVideos: number }
  playlistVideos: PlaylistVideo[]
}

export interface PlaylistSummary {
  id: string
  profileId?: string
  name: string
  description: string | null
  visibility: string
  targetAgeGroup?: string[]
  languages?: string[]
  shareToken?: string | null
  scheduledPublishAt?: string | null
  _count: { playlistVideos: number }
  playlistVideos?: { video: { id: string; title: string; thumbnailUrl: string | null; durationSec?: number | null } }[]
  importedVideoCount?: number
  pendingValidationCount?: number
  skippedVideoCount?: number
  validationQueueFailedCount?: number
  importJob?: PlaylistImportJob
}

export interface PlaylistAccess {
  id: string
  grantedTo: string
  role: 'VIEWER' | 'EDITOR'
  createdAt: string
}

export interface VideoSearchResult {
  id: string
  title: string
  thumbnailUrl: string | null
  embedUrl: string
  durationSec: number | null
  language: string | null
  ageRating: string
  validationStatus: string
}

export interface VideoFavorite {
  id: string
  profileId: string
  videoId: string
  createdAt: string
  video: VideoSummary
}

export interface WatchHistoryItem {
  id: string
  watchedAt: string
  durationWatchedSec: number
  completed: boolean
  video: {
    id: string
    title: string
    thumbnailUrl: string | null
    durationSec?: number | null
    embedUrl?: string
  }
}

export interface InProgressItem {
  positionSec: number
  video: {
    id: string
    title: string
    thumbnailUrl: string | null
    durationSec: number | null
    embedUrl?: string
  }
}

export interface VideoSubmission {
  id: string
  title: string
  sourceUrl: string
  ageRating: string
  language: string | null
  validationStatus: string
  submitterApprovedAt: string | null
  rejectionReason?: string | null
}

export interface AccountLimits {
  planSlug: string
  profiles: { current: number; max: number | null }
  /** `max` applies PER PROFILE; `byProfile` holds the playlist count of each profile. */
  playlists: { current: number; max: number | null; perProfile?: boolean; byProfile?: Record<string, number> }
}

// ── API client ────────────────────────────────────────────────────────────────

export const api = {
  auth: {
    /** Révoque le jeton de renouvellement côté serveur (best effort : l'appelant efface la session locale de toute façon). */
    logout: (token: string, refreshToken: string) =>
      request<void>('/auth/logout', {
        method: 'POST',
        headers: { ...bearer(token).headers, Cookie: `refresh_token=${refreshToken}` },
      }),

    verifyParentPassword: (token: string, password: string) =>
      request<{ verified: true; parentToken: string; expiresIn: number }>('/auth/verify-parent-password', {
        method: 'POST',
        body: JSON.stringify({ password }),
        ...bearer(token),
      }).then((r) => {
        parentToken = r.parentToken
        return r
      }),

    login: (data: { email: string; password: string }) =>
      request<{ accessToken?: string; refreshToken?: string; requiresTwoFactor?: boolean; userId?: string }>(
        '/auth/login', { method: 'POST', body: JSON.stringify(data) }),

    loginWith2fa: (data: { userId: string; code: string }) =>
      request<{ accessToken: string; refreshToken?: string }>('/auth/login/2fa', { method: 'POST', body: JSON.stringify(data) }),

    register: (data: { email: string; password: string; role: 'PARENT' | 'TEACHER'; locale?: string }) =>
      request<{ id: string; email: string; role: string; emailSent?: boolean }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ ...data, locale: data.locale ?? 'fr' }),
      }),

    resendVerification: (data: { email: string }) =>
      request<{ sent: boolean; alreadyVerified?: boolean }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    forgotPassword: (email: string) =>
      request<void>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),

    resetPassword: (token: string, password: string) =>
      request<{ reset: boolean }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      }),

    requestMagicLink: (email: string) =>
      request<void>('/auth/magic-link', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),

    verifyMagicLink: (token: string) =>
      request<{ accessToken: string; refreshToken?: string }>(
        `/auth/magic-link/verify?token=${encodeURIComponent(token)}`,
      ),

    refresh: (refreshToken: string) =>
      request<{ accessToken: string; refreshToken?: string }>('/auth/refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `refresh_token=${refreshToken}`,
          'X-Refresh-Token': refreshToken,
        },
        body: JSON.stringify({ refreshToken }),
      }),
  },

  users: {
    me: (token: string) =>
      request<{
        id: string
        email: string
        role: string
        locale: string
        twoFactorEnabled: boolean
        emailVerified?: boolean
        weeklyDigestEnabled?: boolean
        parentPinConfigured?: boolean
      }>('/users/me', bearer(token)),

    getLimits: (token: string) =>
      request<AccountLimits>('/users/me/limits', bearer(token)),

    /** Household timezone (IANA): schedules, bedtime and daily limit use it. Needs the account password or parent PIN. */
    updateTimezone: (token: string, timezone: string, credential: string) =>
      request<{ id: string; timezone: string | null }>('/users/me/timezone', {
        method: 'PATCH',
        body: JSON.stringify({ timezone, credential }),
        ...bearer(token),
      }),

    updateLocale: (token: string, locale: string) =>
      request<{ id: string; locale: string }>('/users/me/locale', {
        method: 'PATCH',
        body: JSON.stringify({ locale }),
        ...bearer(token),
      }),

    setDigestPreference: (token: string, enabled: boolean) =>
      request<{ id: string; weeklyDigestEnabled: boolean }>('/users/me/digest', {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
        ...bearer(token),
      }),

    changePassword: (token: string, data: { currentPassword?: string; newPassword: string }) =>
      request<{ success: boolean; message: string }>('/users/me/password', {
        method: 'PATCH',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    profiles: (token: string) =>
      request<ProfileSummary[]>('/users/me/profiles', bearer(token)),

    getProfile: (token: string, profileId: string) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}`, bearer(token)),

    createProfile: (
      token: string,
      data: {
        displayName: string
        ageGroup: string
        pin: string
        dailyLimitMin?: number
        sessionLimitMin?: number
        searchDisabled?: boolean
        bedtimeStart?: string
        bedtimeEnd?: string
        breakIntervalMin?: number
        breakDurationMin?: number
      },
    ) =>
      request<ProfileSummary>('/users/me/profiles', {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    updateProfile: (
      token: string,
      profileId: string,
      data: {
        displayName?: string
        ageGroup?: string
        dailyLimitMin?: number
        sessionLimitMin?: number
        searchDisabled?: boolean
        bedtimeStart?: string | null
        bedtimeEnd?: string | null
        breakIntervalMin?: number | null
        breakDurationMin?: number | null
      },
    ) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    deleteProfile: (token: string, profileId: string) =>
      request<void>(`/users/me/profiles/${profileId}`, {
        method: 'DELETE',
        ...bearer(token),
      }),

    changePin: (token: string, profileId: string, data: { currentPin: string; newPin: string }) =>
      request<{ updated?: boolean }>(`/users/me/profiles/${profileId}/pin`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    setViewingBlocked: (token: string, profileId: string, blocked: boolean) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/block-viewing`, {
        method: 'PATCH',
        body: JSON.stringify({ blocked }),
        ...bearer(token),
      }),

    disableTimer: (token: string, profileId: string) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/disable-timer`, {
        method: 'PATCH',
        ...bearer(token),
      }),

    reactivateProfile: (token: string, profileId: string) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/reactivate`, {
        method: 'POST',
        ...bearer(token),
      }),

    getWatchHistory: (token: string, profileId: string, limit = 30) =>
      request<WatchHistoryItem[]>(`/users/me/profiles/${profileId}/history?limit=${limit}`, bearer(token)),

    clearWatchHistory: (token: string, profileId: string) =>
      request<void>(`/users/me/profiles/${profileId}/history`, {
        method: 'DELETE',
        ...bearer(token),
      }),

    verifyPin: (token: string, profileId: string, pin: string) =>
      request<boolean>(`/users/me/profiles/${profileId}/pin/verify`, {
        method: 'POST',
        body: JSON.stringify({ pin }),
        ...bearer(token),
      }),

    recordWatch: (
      token: string,
      profileId: string,
      data: { videoId: string; durationWatchedSec: number; completed: boolean; deviceType?: string; deviceName?: string; actionType?: string },
    ) =>
      request<{ id: string }>(`/users/me/profiles/${profileId}/history`, {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    recordActivity: (
      token: string,
      profileId: string,
      data: { actionType: string; videoId?: string; deviceType?: string; deviceName?: string; details?: Record<string, unknown> },
    ) =>
      request<{ id: string }>(`/users/me/profiles/${profileId}/activity`, {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    getParentHistoryStats: (token: string, params?: { profileId?: string; days?: number }) => {
      const qs = new URLSearchParams()
      if (params?.profileId) qs.set('profileId', params.profileId)
      if (params?.days) qs.set('days', String(params.days))
      return request<ParentHistoryStats>(`/users/me/history/stats?${qs}`, bearer(token))
    },

    remoteStopSession: (token: string, profileId: string, reason?: string) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/remote-stop`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
        ...bearer(token),
      }),

    getBlocks: (token: string, profileId?: string) =>
      request<Array<{ id: string; profileId: string | null; type: string; value: string }>>(
        `/users/me/blocks${profileId ? `?profileId=${profileId}` : ''}`,
        bearer(token),
      ),

    createBlock: (token: string, data: { profileId?: string; type: string; value: string }) =>
      request<{ id: string; profileId: string | null; type: string; value: string }>('/users/me/blocks', {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    deleteBlock: (token: string, blockId: string) =>
      request<void>(`/users/me/blocks/${blockId}`, { method: 'DELETE', ...bearer(token) }),

    notifySessionExpired: (token: string, profileId: string) =>
      request<{ notified: boolean }>(`/users/me/profiles/${profileId}/session-expired`, {
        method: 'POST',
        ...bearer(token),
      }),

    getInProgress: (token: string, profileId: string) =>
      request<InProgressItem[]>(`/users/me/profiles/${profileId}/in-progress`, bearer(token)),

    getProgress: (token: string, profileId: string, videoId: string) =>
      request<{ positionSec: number; completed: boolean }>(
        `/users/me/profiles/${profileId}/progress/${videoId}`,
        bearer(token),
      ),

    saveProgress: (token: string, profileId: string, videoId: string, positionSec: number) =>
      request<{ positionSec: number }>(`/users/me/profiles/${profileId}/progress/${videoId}`, {
        method: 'PUT',
        body: JSON.stringify({ positionSec }),
        ...bearer(token),
      }),
  },

  playlists: {
    list: (token: string, profileId?: string) =>
      request<PlaylistSummary[]>(
        `/playlists${profileId ? `?profileId=${encodeURIComponent(profileId)}` : ''}`,
        bearer(token),
      ),

    /** Child home in one request: visible playlists + first videos of each (replaces N per-playlist requests). */
    childHome: (token: string, profileId: string, perPlaylist = 16) =>
      request<{
        playlists: PlaylistSummary[]
        pages: Array<{ playlistId: string; playlistName: string; items: PlaylistVideo[] }>
      }>(
        `/playlists/child-home?profileId=${encodeURIComponent(profileId)}&perPlaylist=${perPlaylist}`,
        bearer(token),
      ),

    getById: (token: string, id: string, params?: { page?: number; limit?: number; q?: string; profileId?: string }) => {
      const qs = new URLSearchParams()
      if (params?.page) qs.set('page', String(params.page))
      if (params?.limit) qs.set('limit', String(params.limit))
      if (params?.q) qs.set('q', params.q)
      if (params?.profileId) qs.set('profileId', params.profileId)
      const suffix = qs.toString() ? `?${qs}` : ''
      return request<PlaylistDetail>(`/playlists/${id}${suffix}`, bearer(token))
    },

    getVideos: (token: string, id: string, params?: { page?: number; limit?: number; q?: string; profileId?: string }) => {
      const qs = new URLSearchParams()
      if (params?.page) qs.set('page', String(params.page))
      if (params?.limit) qs.set('limit', String(params.limit))
      if (params?.q) qs.set('q', params.q)
      if (params?.profileId) qs.set('profileId', params.profileId)
      return request<{ items: PlaylistVideo[]; total: number; page: number; limit: number; pages: number }>(
        `/playlists/${id}/videos?${qs}`,
        bearer(token),
      )
    },

    startImport: (token: string, id: string, data: { externalPlaylistUrl: string; batchSize?: number }) =>
      request<PlaylistImportJob>(`/playlists/${id}/import`, {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    listImportJobs: (token: string, id: string) =>
      request<PlaylistImportJob[]>(`/playlists/${id}/import-jobs`, bearer(token)),

    getImportJob: (token: string, jobId: string) =>
      request<PlaylistImportJob>(`/playlists/import-jobs/${jobId}`, bearer(token)),

    cancelImportJob: (token: string, jobId: string) =>
      request<PlaylistImportJob>(`/playlists/import-jobs/${jobId}/cancel`, {
        method: 'POST',
        ...bearer(token),
      }),

    pauseImportJob: (token: string, jobId: string) =>
      request<PlaylistImportJob>(`/playlists/import-jobs/${jobId}/pause`, {
        method: 'POST',
        ...bearer(token),
      }),

    resumeImportJob: (token: string, jobId: string) =>
      request<PlaylistImportJob>(`/playlists/import-jobs/${jobId}/resume`, {
        method: 'POST',
        ...bearer(token),
      }),

    create: (
      token: string,
      data: {
        /** Required: a playlist always belongs to a profile. */
        profileId: string
        name: string
        description?: string
        visibility?: 'PRIVATE' | 'SHARED_USERS' | 'SHARED_LINK'
        targetAgeGroup?: string[]
        languages?: string[]
        importExternalPlaylist?: boolean
        externalPlaylistUrl?: string
        asyncImport?: boolean
        batchSize?: number
      },
    ) =>
      request<PlaylistSummary>('/playlists', {
        method: 'POST',
        body: JSON.stringify(data),
        timeoutMs: data.importExternalPlaylist && !data.asyncImport ? 60000 : 15000,
        ...bearer(token),
      }),

    update: (
      token: string,
      id: string,
      data: {
        profileId?: string
        name?: string
        description?: string
        visibility?: 'PRIVATE' | 'SHARED_USERS' | 'SHARED_LINK'
        targetAgeGroup?: string[]
        languages?: string[]
      },
    ) =>
      request<PlaylistSummary>(`/playlists/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    delete: (token: string, id: string) =>
      request<void>(`/playlists/${id}`, {
        method: 'DELETE',
        ...bearer(token),
      }),

    duplicate: (token: string, id: string) =>
      request<PlaylistSummary>(`/playlists/${id}/duplicate`, {
        method: 'POST',
        ...bearer(token),
      }),

    addVideo: (token: string, id: string, videoId: string) =>
      request<{ id: string; position: number }>(`/playlists/${id}/videos`, {
        method: 'POST',
        body: JSON.stringify({ videoId }),
        ...bearer(token),
      }),

    removeVideo: (token: string, id: string, videoId: string) =>
      request<void>(`/playlists/${id}/videos/${videoId}`, {
        method: 'DELETE',
        ...bearer(token),
      }),

    reorderVideos: (token: string, id: string, videoIds: string[]) =>
      request<void>(`/playlists/${id}/videos/reorder`, {
        method: 'PATCH',
        body: JSON.stringify({ videoIds }),
        ...bearer(token),
      }),

    share: (token: string, id: string, data: { email: string; role?: 'VIEWER' | 'EDITOR' }) =>
      request<PlaylistAccess>(`/playlists/${id}/share`, {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    revokeShare: (token: string, id: string, userId: string) =>
      request<void>(`/playlists/${id}/share/${userId}`, {
        method: 'DELETE',
        ...bearer(token),
      }),

    generateShareLink: (token: string, id: string) =>
      request<{ shareToken: string }>(`/playlists/${id}/share-link`, {
        method: 'POST',
        ...bearer(token),
      }),

    schedule: (token: string, id: string, scheduledPublishAt: string | null) =>
      request<{ id: string; scheduledPublishAt: string | null }>(`/playlists/${id}/schedule`, {
        method: 'PATCH',
        body: JSON.stringify({ scheduledPublishAt }),
        ...bearer(token),
      }),
  },

  videos: {
    search: (token: string, params: { q?: string; language?: string; ageRating?: string; page?: number; limit?: number }) => {
      const qs = new URLSearchParams()
      if (params.q) qs.set('q', params.q)
      if (params.language) qs.set('language', params.language)
      if (params.ageRating) qs.set('ageRating', params.ageRating)
      if (params.page) qs.set('page', String(params.page))
      if (params.limit) qs.set('limit', String(params.limit))
      return request<{ items: VideoSearchResult[]; total: number; page: number; pages: number }>(
        `/videos/search?${qs}`,
        bearer(token),
      )
    },

    submit: (token: string, data: { url: string; ageRating?: string; language?: string }) =>
      request<VideoSearchResult>('/videos', {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    mySubmissions: (token: string) =>
      request<VideoSubmission[]>('/videos/submissions', bearer(token)),

    approveSubmission: (token: string, id: string) =>
      request<{ id: string; validationStatus: string }>(`/videos/${id}/submitter-approval`, {
        method: 'PATCH',
        ...bearer(token),
      }),

    approvePlaylistSubmissions: (token: string, playlistId: string) =>
      request<{ queued: number }>(`/videos/playlists/${playlistId}/submissions/approve`, {
        method: 'PATCH',
        ...bearer(token),
      }),

    updateSubmission: (token: string, id: string, data: { title: string }) =>
      request<{ id: string; title: string }>(`/videos/submissions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    getById: (token: string, id: string, profileId?: string) =>
      request<VideoSearchResult>(
        `/videos/${id}${profileId ? `?profileId=${encodeURIComponent(profileId)}` : ''}`,
        bearer(token),
      ),

    /** Flags a video whose embed is permanently unplayable (owner-disabled / removed). */
    reportEmbedStatus: (token: string, id: string, kind: 'embed-disabled' | 'removed') =>
      request<{ videoId: string; embedStatus: string }>(`/videos/${id}/embed-status`, {
        method: 'POST',
        body: JSON.stringify({ kind }),
        ...bearer(token),
      }),

    getSimilar: (token: string, id: string, limit = 8) =>
      request<VideoSummary[]>(`/videos/${id}/similar?limit=${limit}`, bearer(token)),
  },

  support: {
    submitContact: (
      token: string,
      data: { category: string; subject: string; message: string; childProfileId?: string },
    ) =>
      request<{ success: boolean; message: string }>('/support/contact', {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),
  },

  deviceTokens: {
    register: (token: string, data: { token: string; platform: string }) =>
      request<{ registered: boolean }>('/notifications/device-tokens', {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    /** Retrait sans session (déconnexion) : le jeton push est le secret de l'appareil, aucun jeton de compte requis. */
    release: (deviceToken: string) =>
      request<void>('/notifications/device-tokens/release', {
        method: 'POST',
        body: JSON.stringify({ token: deviceToken }),
      }),

    unregister: (token: string, deviceToken: string) =>
      request<{ unregistered: boolean }>('/notifications/device-tokens/unregister', {
        method: 'DELETE',
        body: JSON.stringify({ token: deviceToken }),
        ...bearer(token),
      }),
  },

  favorites: {
    list: (token: string, profileId: string) =>
      request<VideoFavorite[]>(`/users/me/profiles/${profileId}/favorites`, bearer(token)),

    add: (token: string, profileId: string, videoId: string) =>
      request<VideoFavorite>(`/users/me/profiles/${profileId}/favorites/${videoId}`, {
        method: 'POST',
        ...bearer(token),
      }),

    remove: (token: string, profileId: string, videoId: string) =>
      request<void>(`/users/me/profiles/${profileId}/favorites/${videoId}`, {
        method: 'DELETE',
        ...bearer(token),
      }),
  },

  notifications: {
    getPreferences: (token: string) =>
      request<NotificationPreference[]>('/notifications/preferences', bearer(token)),

    updatePreferences: (token: string, preferences: NotificationPreference[]) =>
      request<NotificationPreference[]>('/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferences }),
        ...bearer(token),
      }),
  },

  tvCast: {
    pair: (token: string, pairingCode: string, deviceName?: string) =>
      request<TvSessionInfo>('/tv-cast/pair', {
        method: 'POST',
        body: JSON.stringify({ pairingCode, deviceName }),
        ...bearer(token),
      }),

    listSessions: (token: string) =>
      request<TvSessionInfo[]>('/tv-cast/sessions', bearer(token)),

    sendCommand: (
      token: string,
      sessionId: string,
      command: {
        type: 'PLAY_VIDEO' | 'QUEUE_ADD' | 'QUEUE_REMOVE' | 'QUEUE_NEXT' | 'QUEUE_CLEAR' | 'PLAY' | 'PAUSE' | 'SEEK' | 'SET_VOLUME' | 'MUTE' | 'STOP'
        videoId?: string
        positionSec?: number
        volume?: number
        muted?: boolean
      },
    ) =>
      request<TvSessionInfo>(`/tv-cast/sessions/${sessionId}/command`, {
        method: 'POST',
        body: JSON.stringify(command),
        ...bearer(token),
      }),

    unpair: (token: string, sessionId: string) =>
      request<{ unpaired: boolean }>(`/tv-cast/sessions/${sessionId}`, {
        method: 'DELETE',
        ...bearer(token),
      }),
  },
}
