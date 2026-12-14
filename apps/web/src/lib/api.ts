import { hasRecentUserInteraction, installUserInteractionTracking } from './parentActivity'
import { classifyRefreshStatus, isCredentialCheckPath } from './refreshStatus'
import { cachedGet, invalidateRequestCache, isCacheablePath } from './requestCache'
function getApiUrl(): string {
  if (process.env.NEXT_PUBLIC_API_URL?.startsWith('/')) {
    return process.env.NEXT_PUBLIC_API_URL
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname
    if (host.endsWith('vercel.app') || host.endsWith('nour-play.app')) {
      return '/api/v1'
    }
  }
  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1'
}

const API_URL = getApiUrl()

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public reason?: string) {
    super(message)
  }
}

let activeRefreshPromise: Promise<string | null> | null = null
let onTokenUpdateCallback: ((token: string) => void) | null = null

export function setOnTokenUpdate(callback: ((token: string) => void) | null) {
  onTokenUpdateCallback = callback
}

export type RefreshOutcome =
  | { status: 'ok'; accessToken: string }
  /** Server definitively rejected the session (no/expired/revoked refresh token). */
  | { status: 'invalid' }
  /** Network error, timeout, 5xx or 429: the session may still be valid, never log out. */
  | { status: 'transient' }

async function refreshAccessTokenDetailed(): Promise<RefreshOutcome> {
  if (activeRefreshPromise) {
    const token = await activeRefreshPromise
    return token ? { status: 'ok', accessToken: token } : lastRefreshOutcome
  }
  activeRefreshPromise = (async () => {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      })
      const kind = classifyRefreshStatus(res.status)
      if (kind !== 'ok') {
        lastRefreshOutcome = { status: kind }
        return null
      }
      const data = await res.json().catch(() => null) as { accessToken?: string } | null
      if (data?.accessToken) {
        onTokenUpdateCallback?.(data.accessToken)
        return data.accessToken
      }
      lastRefreshOutcome = { status: 'invalid' }
      return null
    } catch {
      lastRefreshOutcome = { status: 'transient' }
      return null
    } finally {
      activeRefreshPromise = null
    }
  })()
  const token = await activeRefreshPromise
  return token ? { status: 'ok', accessToken: token } : lastRefreshOutcome
}

let lastRefreshOutcome: RefreshOutcome = { status: 'invalid' }

async function refreshAccessToken(): Promise<string | null> {
  const outcome = await refreshAccessTokenDetailed()
  return outcome.status === 'ok' ? outcome.accessToken : null
}

async function request<T>(path: string, init: RequestInit = {}, isRetry = false): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  if (method !== 'GET') {
    try {
      return await requestNetwork<T>(path, init, isRetry)
    } finally {
      invalidateRequestCache()
    }
  }
  if (isRetry || init.signal || !isCacheablePath(path)) return requestNetwork<T>(path, init, isRetry)
  const auth = (init.headers as Record<string, string> | undefined)?.Authorization ?? ''
  return cachedGet<T>(`${auth}|${path}`, () => requestNetwork<T>(path, init, isRetry))
}

async function requestNetwork<T>(path: string, init: RequestInit = {}, isRetry = false): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })

  // En cas de 401 Unauthorized sur une requête authentifiée, tenter un rafraîchissement transparent du token
  if (
    res.status === 401
    && !isRetry
    && !path.startsWith('/auth/login')
    && !path.startsWith('/auth/refresh')
    && !isCredentialCheckPath(path)
  ) {
    const newToken = await refreshAccessToken()
    if (newToken) {
      const newHeaders: Record<string, string> = {
        ...(init.headers as Record<string, string>),
        'Content-Type': 'application/json',
        Authorization: `Bearer ${newToken}`,
      }
      return request<T>(path, { ...init, headers: newHeaders }, true)
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { message?: string | string[]; code?: string; reason?: string }
    const rawMsg = Array.isArray(body.message) ? body.message.join(' ') : body.message
    const msg =
      res.status === 429 && (!rawMsg || /throttler|too many requests/i.test(rawMsg))
        ? 'Trop de tentatives. Veuillez patienter une minute avant de réessayer.'
        : (rawMsg ?? res.statusText)
    notifyParentLockRequired(res.status, body.code)
    throw new ApiError(res.status, msg, body.code, body.reason)
  }

  // Sliding renewal: the API re-issues the parent token while the parent is active.
  const renewedParentToken = res.headers.get('X-Parent-Token')
  if (renewedParentToken) setParentToken(renewedParentToken)

  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

// ── Domain types ──────────────────────────────────────────────────────────────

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

export interface ParentHistoryItem {
  id: string
  watchedAt: string
  durationWatchedSec: number
  completed: boolean
  deviceType?: string | null
  deviceName?: string | null
  actionType: string
  profile: { id: string; displayName: string; ageGroup: string }
  video: {
    id: string
    title: string
    channelName?: string | null
    thumbnailUrl: string | null
    durationSec: number | null
    embedUrl: string
    tags?: Array<{ tag: { id: string; name: string } }>
  }
}

export interface ParentHistoryStats {
  days: number
  totalWatchedSec: number
  totalViews: number
  watchTimeByDay: Array<{ date: string; watchedSec: number }>
  byProfile: Array<{ profile: { id: string; displayName: string; ageGroup?: string }; views: number; watchedSec: number }>
  topVideos: Array<{
    video: { id: string; title: string; channelName?: string | null; thumbnailUrl: string | null; durationSec: number | null }
    watchCount: number
    totalWatchedSec: number
  }>
}

export interface TvQueueItem {
  videoId: string
  title: string
  embedUrl: string
  thumbnailUrl?: string | null
  durationSec?: number | null
}

export interface TvSessionInfo {
  id: string
  pairingCode: string
  deviceName: string
  status: string
  currentVideoId: string | null
  queue: TvQueueItem[]
  playbackState?: { playing?: boolean; positionSec?: number; volume?: number; muted?: boolean } | null
  qrPayload?: string
  expiresAt: string
}

export interface ClassroomInfo {
  id: string
  name: string
  description?: string | null
  ageGroup?: string | null
  members: Array<{ profile: { id: string; displayName: string; ageGroup: string; isViewingBlocked: boolean } }>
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
  /** UNAVAILABLE: owner disabled embedding / removed; hidden from child profiles. */
  embedStatus?: 'OK' | 'UNAVAILABLE'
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

/** Quotas du compte. `playlists.max` s'applique PAR profil ; `byProfile` donne le nombre par profil. */
export interface AccountLimits {
  planSlug: string
  profiles: { current: number; max: number | null }
  playlists: { current: number; max: number | null; perProfile?: boolean; byProfile?: Record<string, number> }
}

export interface PlaylistSummary {
  id: string
  /** Profil auquel la playlist est rattachée (toujours défini côté serveur). */
  profileId?: string
  name: string
  description: string | null
  visibility: string
  targetAgeGroup?: string[]
  languages?: string[]
  shareToken?: string | null
  scheduledPublishAt: string | null
  createdAt?: string
  updatedAt?: string
  _count: { playlistVideos: number }
  playlistVideos?: { video: { id: string; title: string; thumbnailUrl: string | null } }[]
  importedVideoCount?: number
  pendingValidationCount?: number
  skippedVideoCount?: number
  validationQueueFailedCount?: number
  importJob?: PlaylistImportJob
}

export interface ScheduledPlaylist {
  id: string
  name: string
  visibility: string
  scheduledPublishAt: string
  targetAgeGroup: string[]
  _count: { playlistVideos: number }
  owner: { id: string; email: string }
}

export interface Tag {
  id: string
  name: string
  locale: string
}

export interface VideoSearchResult {
  id: string
  title: string
  description?: string | null
  thumbnailUrl: string | null
  embedUrl: string
  durationSec: number | null
  language: string | null
  ageRating: string
  validationStatus: string
  submitterApprovedAt?: string | null
  source?: { name: string; slug: string }
}

export interface VideoSubmission {
  id: string
  title: string
  thumbnailUrl: string | null
  validationStatus: string
  submitterApprovedAt: string | null
  createdAt: string
  rejectionReason?: string | null
}

export interface PlaylistAccess {
  id: string
  grantedTo: string
  role: 'VIEWER' | 'EDITOR'
  createdAt: string
}

export interface Notification {
  id: string
  type: string
  payload: Record<string, unknown>
  readAt: string | null
  createdAt: string
}

export interface ProfileAnalytics {
  today: { watchedSec: number; count: number }
  week: { watchedSec: number; count: number }
  month: { watchedSec: number; count: number; completionRate: number }
  watchTimeByDay: Array<{ date: string; watchedSec: number }>
  watchTimeByMonth: Array<{ date: string; watchedSec: number }>
  topVideos: Array<{
    video: { id: string; title: string; thumbnailUrl: string | null; durationSec: number | null }
    watchCount: number
    totalWatchedSec: number
  }>
}

export interface VideoRating {
  profileId: string
  videoId: string
  rating: 'THUMBS_UP' | 'THUMBS_DOWN'
  ratedAt: string
  video: { id: string; title: string; thumbnailUrl: string | null }
}

export interface UserBlock {
  id: string
  userId: string
  profileId: string | null
  type: 'CHANNEL_WHITELIST' | 'CHANNEL_BLACKLIST' | 'KEYWORD_BLACKLIST' | 'KEYWORD_WHITELIST'
  value: string
  createdAt: string
}

export interface ProfileCategoryLimit {
  id: string
  profileId: string
  tagId: string
  dailyLimitMin: number
  tag: { id: string; name: string; locale: string }
}

export interface VideoSource {
  id: string
  name: string
  slug: string
  baseUrl: string
  embedAllowed: boolean
  isActive: boolean
  cguVersion: string | null
  cguCheckedAt: string | null
  embedPolicy: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
  _count: { videos: number }
}

export interface GdprRequest {
  id: string
  type: 'EXPORT' | 'DELETE' | 'RECTIFICATION'
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'REJECTED'
  requestedAt: string
  processedAt: string | null
  exportUrl: string | null
  notes: string | null
}

export interface GdprAdminRequest extends GdprRequest {
  user: { id: string; email: string }
}

export interface GdprAdminStats {
  totalUsers: number
  pendingTotal: number
  requests: Record<string, Record<string, number>>
  consentCoverage: Record<string, { active: number; total: number; pct: number }>
}

export interface ApprovalVideoInfo {
  id: string
  title: string
  thumbnailUrl: string | null
  ageRating: string
}

export interface ParentalApprovalRequest {
  id: string
  profileId: string
  videoId: string
  status: 'PENDING' | 'APPROVED' | 'DENIED'
  requestedAt: string
  resolvedAt: string | null
  video: ApprovalVideoInfo
  profile: { id: string; displayName: string; ageGroup?: string }
}

export interface ConsentRecord {
  id: string
  type: string
  version: string
  consentedAt: string
  revokedAt: string | null
}

export interface VideoFavorite {
  id: string
  profileId: string
  videoId: string
  createdAt: string
  video: VideoSummary
}

export interface SubscriptionPlan {
  id: string
  name: string
  slug: string
  priceEur: number
  interval: 'MONTHLY' | 'YEARLY'
  features: string[]
}

export interface AuditLogEntry {
  id: string
  actorId: string | null
  actorRole: string | null
  action: string
  resourceType: string
  resourceId: string | null
  metadata: Record<string, unknown> | null
  ip: string | null
  userAgent: string | null
  occurredAt: string
  actor: { id: string; email: string; role: string } | null
}

export interface UserSubscription {
  id: string
  status: 'ACTIVE' | 'CANCELLED' | 'PAST_DUE' | 'TRIALING' | 'EXPIRED'
  startedAt: string
  expiresAt: string | null
  cancelledAt: string | null
  plan: { id: string; name: string; slug: string; priceEur: number; interval: string }
}

export interface WatchPartyCreated {
  id: string
  code: string
  hostId: string
  playlistId: string
  expiresAt: string
}

export interface WatchPartyInfo {
  id: string
  code: string
  hostId: string
  expiresAt: string
  playlist: { id: string; name: string; _count: { playlistVideos: number } }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// -- Jeton "mode parent" (exige par l'API pour l'historique)
installUserInteractionTracking(typeof window !== 'undefined' ? window : undefined)

const PARENT_TOKEN_KEY = 'nourplay_parent_token'
export const PARENT_LOCK_EVENT = 'nourplay:parent-lock-required'
let parentTokenMem: string | null = null

export function setParentToken(token: string | null) {
  parentTokenMem = token
  try {
    if (token) sessionStorage.setItem(PARENT_TOKEN_KEY, token)
    else sessionStorage.removeItem(PARENT_TOKEN_KEY)
  } catch {}
}

function getParentToken(): string | null {
  if (parentTokenMem) return parentTokenMem
  try {
    return typeof window !== 'undefined' ? sessionStorage.getItem(PARENT_TOKEN_KEY) : null
  } catch {
    return null
  }
}

function notifyParentLockRequired(status: number, code?: string) {
  if (status === 403 && code === 'PARENT_UNLOCK_REQUIRED') {
    setParentToken(null)
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(PARENT_LOCK_EVENT))
  }
}

function bearer(token: string): { headers: Record<string, string> } {
  const parent = getParentToken()
  // The activity flag lets the API renew the unlock; it is sent only after a real user interaction.
  const activity: Record<string, string> = parent && hasRecentUserInteraction() ? { 'X-Parent-Activity': '1' } : {}
  return { headers: { Authorization: `Bearer ${token}`, ...(parent ? { 'X-Parent-Token': parent } : {}), ...activity } }
}

async function requestBlob(path: string, init: RequestInit = {}, isRetry = false): Promise<Blob> {
  const res = await fetch(`${API_URL}${path}`, { ...init, credentials: 'include' })

  if (
    res.status === 401
    && !isRetry
    && !path.startsWith('/auth/login')
    && !path.startsWith('/auth/refresh')
    && !isCredentialCheckPath(path)
  ) {
    const newToken = await refreshAccessToken()
    if (newToken) {
      const newHeaders: Record<string, string> = {
        ...(init.headers as Record<string, string>),
        Authorization: `Bearer ${newToken}`,
      }
      return requestBlob(path, { ...init, headers: newHeaders }, true)
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { message?: string | string[]; code?: string; reason?: string }
    const rawMsg = Array.isArray(body.message) ? body.message.join(' ') : body.message
    const msg =
      res.status === 429 && (!rawMsg || /throttler|too many requests/i.test(rawMsg))
        ? 'Trop de tentatives. Veuillez patienter une minute avant de réessayer.'
        : (rawMsg ?? res.statusText)
    notifyParentLockRequired(res.status, body.code)
    throw new ApiError(res.status, msg, body.code, body.reason)
  }
  return res.blob()
}

// ── API client ────────────────────────────────────────────────────────────────

export const api = {
  auth: {
    register: (data: { email: string; password: string; role?: string; locale?: string }) =>
      request<{ id: string; email: string }>('/auth/register', { method: 'POST', body: JSON.stringify(data) }),

    verifyParentPassword: (token: string, password: string) =>
      request<{ verified: true; parentToken: string; expiresIn: number }>('/auth/verify-parent-password', {
        method: 'POST',
        body: JSON.stringify({ password }),
        ...bearer(token),
      }).then((r) => {
        setParentToken(r.parentToken)
        return r
      }),

    login: (data: { email: string; password: string }) =>
      request<{ accessToken?: string; requiresTwoFactor?: boolean; userId?: string }>(
        '/auth/login', { method: 'POST', body: JSON.stringify(data) }),

    loginWith2fa: (data: { userId: string; code: string }) =>
      request<{ accessToken: string }>('/auth/login/2fa', { method: 'POST', body: JSON.stringify(data) }),

    logout: (token?: string | null) =>
      request<void>('/auth/logout', { method: 'POST', ...(token ? bearer(token) : {}) }),

    refresh: async (): Promise<{ accessToken: string } | undefined> => {
      const accessToken = await refreshAccessToken()
      return accessToken ? { accessToken } : undefined
    },

    /** Like refresh() but distinguishes a rejected session from a transient failure. */
    refreshSession: refreshAccessTokenDetailed,

    verifyEmail: (token: string) =>
      request<{ verified: boolean }>('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) }),

    resendVerification: (data?: { email?: string }, token?: string) =>
      request<{ sent: boolean; alreadyVerified?: boolean }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify(data ?? {}),
        ...(token ? bearer(token) : {}),
      }),

    forgotPassword: (email: string) =>
      request<void>('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),

    resetPassword: (token: string, password: string) =>
      request<{ reset: boolean }>('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) }),

    initTotp: (token: string) =>
      request<{ qrCode: string; secret: string; otpauth: string }>('/auth/2fa/init', { method: 'POST', ...bearer(token) }),

    enableTotp: (token: string, code: string) =>
      request<{ enabled: boolean }>('/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code }), ...bearer(token) }),

    disableTotp: (token: string, code: string) =>
      request<{ disabled: boolean }>('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ code }), ...bearer(token) }),

    requestMagicLink: (email: string) =>
      request<void>('/auth/magic-link', { method: 'POST', body: JSON.stringify({ email }) }),

    verifyMagicLink: (token: string) =>
      request<{ accessToken: string }>(`/auth/magic-link/verify?token=${encodeURIComponent(token)}`),
  },

  users: {
    me: (token: string, skipRefreshRetry = false) =>
      request<{ id: string; email: string; role: string; locale: string; weeklyDigestEnabled: boolean; twoFactorEnabled: boolean }>(
        '/users/me',
        bearer(token),
        skipRefreshRetry,
      ),

    updateMe: (token: string, data: { email?: string; locale?: string; weeklyDigestEnabled?: boolean }) =>
      request<{ id: string; email: string; role: string; locale: string; weeklyDigestEnabled: boolean; twoFactorEnabled: boolean }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    changePassword: (token: string, data: { currentPassword?: string; newPassword: string }) =>
      request<{ success: boolean; message: string }>('/users/me/password', {
        method: 'PATCH',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    /** Household timezone (IANA): schedules, bedtime and daily limit use it. Needs the account password or parent PIN. */
    updateTimezone: (token: string, timezone: string, credential: string) =>
      request<{ id: string; timezone: string | null }>('/users/me/timezone', { method: 'PATCH', body: JSON.stringify({ timezone, credential }), ...bearer(token) }),

    updateLocale: (token: string, locale: string) =>
      request<{ id: string; locale: string }>('/users/me/locale', { method: 'PATCH', body: JSON.stringify({ locale }), ...bearer(token) }),

    setDigestPreference: (token: string, enabled: boolean) =>
      request<{ id: string; weeklyDigestEnabled: boolean }>('/users/me/digest', { method: 'PATCH', body: JSON.stringify({ enabled }), ...bearer(token) }),

    profiles: (token: string) =>
      request<ProfileSummary[]>('/users/me/profiles', bearer(token)),

    getLimits: (token: string) =>
      request<AccountLimits>('/users/me/limits', bearer(token)),

    getProfile: (token: string, profileId: string) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}`, bearer(token)),

    createProfile: (
      token: string,
      data: {
        displayName: string
        ageGroup: string
        pin: string
        birthYear?: number
        dailyLimitMin?: number
        sessionLimitMin?: number
        searchDisabled?: boolean
        bedtimeStart?: string
        bedtimeEnd?: string
        breakIntervalMin?: number
        breakDurationMin?: number
      },
    ) => request<ProfileSummary>('/users/me/profiles', { method: 'POST', body: JSON.stringify(data), ...bearer(token) }),

    updateProfile: (
      token: string,
      profileId: string,
      data: {
        displayName?: string
        ageGroup?: string
        dailyLimitMin?: number | null
        sessionLimitMin?: number | null
        viewingSchedule?: Record<string, string[]> | null
        avatarKey?: string | null
        searchDisabled?: boolean
        bedtimeStart?: string | null
        bedtimeEnd?: string | null
        breakIntervalMin?: number | null
        breakDurationMin?: number | null
      },
    ) => request<ProfileSummary>(`/users/me/profiles/${profileId}`, { method: 'PATCH', body: JSON.stringify(data), ...bearer(token) }),

    deleteProfile: (token: string, profileId: string) =>
      request<void>(`/users/me/profiles/${profileId}`, { method: 'DELETE', ...bearer(token) }),

    changePin: (token: string, profileId: string, currentPin: string, newPin: string) =>
      request<{ changed: boolean }>(`/users/me/profiles/${profileId}/pin`, {
        method: 'PATCH',
        body: JSON.stringify({ currentPin, newPin }),
        ...bearer(token),
      }),

    verifyPin: (token: string, profileId: string, pin: string) =>
      request<boolean>(`/users/me/profiles/${profileId}/pin/verify`, {
        method: 'POST',
        body: JSON.stringify({ pin }),
        ...bearer(token),
      }),

    getProfileAnalytics: (token: string, profileId: string) =>
      request<ProfileAnalytics>(`/users/me/profiles/${profileId}/analytics`, bearer(token)),

    getWatchHistory: (token: string, profileId: string, limit = 20) =>
      request<Array<{ id: string; watchedAt: string; durationWatchedSec: number; completed: boolean; video: VideoSummary }>>(
        `/users/me/profiles/${profileId}/history?limit=${limit}`,
        bearer(token),
      ),

    recordWatch: (
      token: string,
      profileId: string,
      data: {
        videoId: string
        durationWatchedSec: number
        completed: boolean
        deviceType?: string
        deviceName?: string
        actionType?: string
      },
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

    getParentHistory: (
      token: string,
      params?: { profileId?: string; from?: string; to?: string; category?: string; q?: string; actionType?: string; page?: number; limit?: number },
    ) => {
      const qs = new URLSearchParams()
      if (params?.profileId) qs.set('profileId', params.profileId)
      if (params?.from) qs.set('from', params.from)
      if (params?.to) qs.set('to', params.to)
      if (params?.category) qs.set('category', params.category)
      if (params?.q) qs.set('q', params.q)
      if (params?.actionType) qs.set('actionType', params.actionType)
      if (params?.page) qs.set('page', String(params.page))
      if (params?.limit) qs.set('limit', String(params.limit))
      return request<{
        items: ParentHistoryItem[]
        activityEvents: Array<{
          id: string
          actionType: string
          deviceType?: string | null
          deviceName?: string | null
          occurredAt: string
          profile: { id: string; displayName: string }
          video?: { id: string; title: string; channelName?: string | null } | null
        }>
        total: number
        page: number
        limit: number
        pages: number
      }>(`/users/me/history?${qs}`, bearer(token))
    },

    getParentHistoryStats: (token: string, params?: { profileId?: string; days?: number }) => {
      const qs = new URLSearchParams()
      if (params?.profileId) qs.set('profileId', params.profileId)
      if (params?.days) qs.set('days', String(params.days))
      return request<ParentHistoryStats>(`/users/me/history/stats?${qs}`, bearer(token))
    },

    exportParentHistory: (
      token: string,
      params?: { profileId?: string; from?: string; to?: string; category?: string; q?: string; format?: 'csv' | 'json' },
    ) => {
      const qs = new URLSearchParams()
      if (params?.profileId) qs.set('profileId', params.profileId)
      if (params?.from) qs.set('from', params.from)
      if (params?.to) qs.set('to', params.to)
      if (params?.category) qs.set('category', params.category)
      if (params?.q) qs.set('q', params.q)
      if (params?.format) qs.set('format', params.format)
      return requestBlob(`/users/me/history/export?${qs}`, bearer(token))
    },

    remoteStopSession: (token: string, profileId: string, reason?: string) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/remote-stop`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
        ...bearer(token),
      }),

    clearHistory: (token: string, profileId: string) =>
      request<void>(`/users/me/profiles/${profileId}/history`, {
        method: 'DELETE',
        ...bearer(token),
      }),

    getInProgress: (token: string, profileId: string) =>
      request<Array<{ positionSec: number; updatedAt: string; video: { id: string; title: string; thumbnailUrl: string | null; durationSec: number | null; embedUrl: string } }>>(
        `/users/me/profiles/${profileId}/in-progress`,
        bearer(token),
      ),

    getProgress: (token: string, profileId: string, videoId: string) =>
      request<{ positionSec: number; completed: boolean }>(
        `/users/me/profiles/${profileId}/progress/${videoId}`,
        bearer(token),
      ),

    saveProgress: (token: string, profileId: string, videoId: string, positionSec: number) =>
      request<void>(`/users/me/profiles/${profileId}/progress/${videoId}`, {
        method: 'PUT',
        body: JSON.stringify({ positionSec }),
        ...bearer(token),
      }),

    getDailyWatchTime: (token: string, profileId: string) =>
      request<{ watchedSec: number; isViewingBlocked?: boolean }>(`/users/me/profiles/${profileId}/daily-watch-time`, bearer(token)),

    setViewingBlocked: (token: string, profileId: string, blocked: boolean) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/block-viewing`, {
        method: 'PATCH',
        body: JSON.stringify({ blocked }),
        ...bearer(token),
      }),

    reactivateProfile: (token: string, profileId: string) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/reactivate`, {
        method: 'POST',
        ...bearer(token),
      }),

    addWatchTime: (token: string, profileId: string, additionalMinutes: number) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/add-time`, {
        method: 'PATCH',
        body: JSON.stringify({ additionalMinutes }),
        ...bearer(token),
      }),

    disableTimer: (token: string, profileId: string) =>
      request<ProfileSummary>(`/users/me/profiles/${profileId}/disable-timer`, {
        method: 'PATCH',
        ...bearer(token),
      }),

    notifySessionExpired: (token: string, profileId: string) =>
      request<{ notified: boolean }>(`/users/me/profiles/${profileId}/session-expired`, {
        method: 'POST',
        ...bearer(token),
      }),

    exportHistory: (token: string, profileId: string) =>
      requestBlob(`/users/me/profiles/${profileId}/history/export`, bearer(token)),

    getProfileRatings: (token: string, profileId: string) =>
      request<VideoRating[]>(`/users/me/profiles/${profileId}/ratings`, bearer(token)),

    getVideoRating: (token: string, profileId: string, videoId: string) =>
      request<{ rating: 'THUMBS_UP' | 'THUMBS_DOWN' | null }>(`/users/me/profiles/${profileId}/ratings/${videoId}`, bearer(token)),

    rateVideo: (token: string, profileId: string, videoId: string, rating: 'THUMBS_UP' | 'THUMBS_DOWN' | null) =>
      request<{ rating: string | null }>(`/users/me/profiles/${profileId}/ratings/${videoId}`, {
        method: 'PUT',
        body: JSON.stringify({ rating }),
        ...bearer(token),
      }),
  },

  playlists: {
    /** Pass the child profileId from child views: the server then applies age filter, blocks and approval rules. */
    list: (token: string, profileId?: string) =>
      request<PlaylistSummary[]>(`/playlists${profileId ? `?profileId=${encodeURIComponent(profileId)}` : ''}`, bearer(token)),

    getById: (token: string, id: string, profileId?: string, params?: { page?: number; limit?: number; q?: string }) => {
      const qs = new URLSearchParams()
      if (profileId) qs.set('profileId', profileId)
      if (params?.page) qs.set('page', String(params.page))
      if (params?.limit) qs.set('limit', String(params.limit))
      if (params?.q) qs.set('q', params.q)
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
        /** Obligatoire : une playlist appartient toujours à un profil. */
        profileId: string
        name: string
        description?: string
        visibility?: string
        targetAgeGroup?: string[]
        languages?: string[]
        importExternalPlaylist?: boolean
        externalPlaylistUrl?: string
        asyncImport?: boolean
        batchSize?: number
      },
    ) => request<PlaylistSummary>('/playlists', { method: 'POST', body: JSON.stringify(data), ...bearer(token) }),

    update: (
      token: string,
      id: string,
      data: { profileId?: string; name?: string; description?: string; visibility?: string; targetAgeGroup?: string[]; languages?: string[] },
    ) => request<PlaylistSummary>(`/playlists/${id}`, { method: 'PATCH', body: JSON.stringify(data), ...bearer(token) }),

    delete: (token: string, id: string) =>
      request<void>(`/playlists/${id}`, { method: 'DELETE', ...bearer(token) }),

    addVideo: (token: string, id: string, videoId: string, position?: number) =>
      request<{ id: string; position: number }>(`/playlists/${id}/videos`, {
        method: 'POST',
        body: JSON.stringify({ videoId, ...(position !== undefined && { position }) }),
        ...bearer(token),
      }),

    removeVideo: (token: string, id: string, videoId: string) =>
      request<void>(`/playlists/${id}/videos/${videoId}`, { method: 'DELETE', ...bearer(token) }),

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
      request<void>(`/playlists/${id}/share/${userId}`, { method: 'DELETE', ...bearer(token) }),

    generateShareLink: (token: string, id: string) =>
      request<{ shareToken: string }>(`/playlists/${id}/share-link`, { method: 'POST', ...bearer(token) }),

    getShared: (shareToken: string) =>
      request<PlaylistDetail>(`/playlists/shared/${shareToken}`),

    schedule: (token: string, id: string, scheduledPublishAt: string | null) =>
      request<{ id: string; scheduledPublishAt: string | null }>(`/playlists/${id}/schedule`, {
        method: 'PATCH',
        body: JSON.stringify({ scheduledPublishAt }),
        ...bearer(token),
      }),

    listScheduled: (token: string) =>
      request<ScheduledPlaylist[]>('/playlists/scheduled', bearer(token)),

    duplicate: (token: string, id: string) =>
      request<PlaylistSummary>(`/playlists/${id}/duplicate`, { method: 'POST', ...bearer(token) }),

    exportCsv: (token: string, id: string) =>
      requestBlob(`/playlists/${id}/export`, bearer(token)),
  },

  videos: {
    autocomplete: (token: string, q: string) =>
      request<Array<{ id: string; title: string; thumbnailUrl?: string | null }>>(
        `/videos/autocomplete?q=${encodeURIComponent(q)}`,
        bearer(token),
      ),

    listTags: (token: string) =>
      request<Tag[]>('/videos/tags', bearer(token)),

    search: (token: string, params: { q?: string; language?: string; ageRating?: string; tags?: string[]; page?: number; limit?: number }) => {
      const qs = new URLSearchParams()
      if (params.q) qs.set('q', params.q)
      if (params.language) qs.set('language', params.language)
      if (params.ageRating) qs.set('ageRating', params.ageRating)
      if (params.tags?.length) qs.set('tags', params.tags.join(','))
      if (params.page) qs.set('page', String(params.page))
      if (params.limit) qs.set('limit', String(params.limit))
      return request<{ items: VideoSearchResult[]; total: number; page: number; pages: number }>(
        `/videos/search?${qs}`,
        bearer(token),
      )
    },

    getById: (token: string, id: string, profileId?: string) =>
      request<VideoSearchResult>(`/videos/${id}${profileId ? `?profileId=${profileId}` : ''}`, bearer(token)),

    /** Flags a video whose embed is permanently unplayable (owner-disabled / removed). */
    reportEmbedStatus: (token: string, id: string, kind: 'embed-disabled' | 'removed') =>
      request<{ videoId: string; embedStatus: string }>(`/videos/${id}/embed-status`, {
        method: 'POST',
        body: JSON.stringify({ kind }),
        ...bearer(token),
      }),

    getSimilar: (token: string, id: string, limit = 4) =>
      request<VideoSummary[]>(`/videos/${id}/similar?limit=${limit}`, bearer(token)),

    getRatings: (token: string, id: string) =>
      request<{ thumbsUp: number; thumbsDown: number; total: number }>(`/videos/${id}/ratings`, bearer(token)),

    submit: (token: string, data: { url: string; ageRating?: string; language?: string }) =>
      request<VideoSearchResult>('/videos', { method: 'POST', body: JSON.stringify(data), ...bearer(token) }),

    mySubmissions: (token: string) =>
      request<VideoSubmission[]>('/videos/submissions', bearer(token)),

    approveSubmission: (token: string, id: string) =>
      request<Pick<VideoSubmission, 'id' | 'title' | 'validationStatus' | 'submitterApprovedAt'>>(
        `/videos/${id}/submitter-approval`,
        { method: 'PATCH', ...bearer(token) },
      ),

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

    report: (token: string, id: string, data: { reason: string; description?: string }) =>
      request<{ id: string }>(`/videos/${id}/report`, { method: 'POST', body: JSON.stringify(data), ...bearer(token) }),

    adminQueue: (token: string, params?: { status?: string; q?: string; page?: number; limit?: number }) => {
      const qs = new URLSearchParams()
      if (params?.status) qs.set('status', params.status)
      if (params?.q) qs.set('q', params.q)
      if (params?.page) qs.set('page', String(params.page))
      if (params?.limit) qs.set('limit', String(params.limit))
      return request<{
        items: Array<{
          id: string; title: string; thumbnailUrl: string | null
          validationStatus: string; ageRating: string; language: string | null
          createdAt: string; submittedById: string | null
          source: { name: string; slug: string } | null
        }>
        total: number; page: number; pages: number
      }>(`/videos/admin/queue?${qs}`, bearer(token))
    },

    bulkUpdateStatus: (token: string, ids: string[], action: 'APPROVE' | 'REJECT') =>
      request<{ updated: number }>('/videos/admin/bulk', {
        method: 'PATCH',
        body: JSON.stringify({ ids, action }),
        ...bearer(token),
      }),

    approveAll: (token: string) =>
      request<{ updated: number }>('/videos/admin/approve-all', {
        method: 'POST',
        ...bearer(token),
      }),

    listSources: (token: string) =>
      request<VideoSource[]>('/videos/sources', bearer(token)),

    createSource: (
      token: string,
      data: { name: string; slug: string; baseUrl: string; embedAllowed?: boolean; cguVersion?: string; embedPolicy?: Record<string, unknown> },
    ) => request<VideoSource>('/videos/sources', { method: 'POST', body: JSON.stringify(data), ...bearer(token) }),

    updateSource: (
      token: string,
      id: string,
      data: { embedAllowed?: boolean; isActive?: boolean; cguVersion?: string; baseUrl?: string; embedPolicy?: Record<string, unknown> | null },
    ) => request<VideoSource>(`/videos/sources/${id}`, { method: 'PATCH', body: JSON.stringify(data), ...bearer(token) }),

    verifySource: (token: string, id: string) =>
      request<VideoSource>(`/videos/sources/${id}/verify`, { method: 'POST', ...bearer(token) }),
  },

  blocks: {
    list: (token: string, profileId?: string) =>
      request<UserBlock[]>(`/users/me/blocks${profileId ? `?profileId=${profileId}` : ''}`, bearer(token)),

    create: (token: string, data: { profileId?: string; type: string; value: string }) =>
      request<UserBlock>('/users/me/blocks', { method: 'POST', body: JSON.stringify(data), ...bearer(token) }),

    delete: (token: string, blockId: string) =>
      request<void>(`/users/me/blocks/${blockId}`, { method: 'DELETE', ...bearer(token) }),
  },

  categoryLimits: {
    list: (token: string, profileId: string) =>
      request<ProfileCategoryLimit[]>(`/users/me/profiles/${profileId}/category-limits`, bearer(token)),

    upsert: (token: string, profileId: string, tagId: string, dailyLimitMin: number) =>
      request<ProfileCategoryLimit>(`/users/me/profiles/${profileId}/category-limits/${tagId}`, {
        method: 'PUT',
        body: JSON.stringify({ dailyLimitMin }),
        ...bearer(token),
      }),

    delete: (token: string, profileId: string, tagId: string) =>
      request<void>(`/users/me/profiles/${profileId}/category-limits/${tagId}`, {
        method: 'DELETE',
        ...bearer(token),
      }),
  },

  notifications: {
    list: (token: string, params?: { page?: number; limit?: number; unread?: boolean }) => {
      const qs = new URLSearchParams()
      if (params?.page) qs.set('page', String(params.page))
      if (params?.limit) qs.set('limit', String(params.limit))
      if (params?.unread !== undefined) qs.set('unread', String(params.unread))
      return request<{ items: Notification[]; total: number; unread: number; page: number; limit: number }>(
        `/notifications?${qs}`, bearer(token))
    },

    markRead: (token: string, id: string) =>
      request<Notification>(`/notifications/${id}/read`, { method: 'PATCH', ...bearer(token) }),

    markAllRead: (token: string) =>
      request<{ updated: number }>('/notifications/read-all', { method: 'PATCH', ...bearer(token) }),

    delete: (token: string, id: string) =>
      request<void>(`/notifications/${id}`, { method: 'DELETE', ...bearer(token) }),

    getVapidKey: () =>
      request<{ publicKey: string }>('/notifications/web-push/vapid-key'),

    subscribeWebPush: (token: string, sub: { endpoint: string; p256dh: string; auth: string }) =>
      request<{ subscribed: boolean }>('/notifications/web-push/subscribe', {
        method: 'POST',
        body: JSON.stringify(sub),
        ...bearer(token),
      }),

    unsubscribeWebPush: (token: string, endpoint: string) =>
      request<{ unsubscribed: boolean }>('/notifications/web-push/unsubscribe', {
        method: 'DELETE',
        body: JSON.stringify({ endpoint }),
        ...bearer(token),
      }),

    getPreferences: (token: string) =>
      request<NotificationPreference[]>('/notifications/preferences', bearer(token)),

    updatePreferences: (token: string, preferences: NotificationPreference[]) =>
      request<NotificationPreference[]>('/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferences }),
        ...bearer(token),
      }),
  },

  gdpr: {
    requestExport: (token: string) =>
      request<GdprRequest>('/gdpr/export', { method: 'POST', ...bearer(token) }),

    requestDeletion: (token: string) =>
      request<GdprRequest>('/gdpr/delete', { method: 'POST', ...bearer(token) }),

    myRequests: (token: string) =>
      request<GdprRequest[]>('/gdpr/my-requests', bearer(token)),

    getRequest: (token: string, id: string) =>
      request<GdprRequest>(`/gdpr/requests/${id}`, bearer(token)),

    getMyData: (token: string) =>
      request<Record<string, unknown>>('/gdpr/my-data', bearer(token)),

    adminStats: (token: string) =>
      request<GdprAdminStats>('/gdpr/admin/stats', bearer(token)),

    adminListRequests: (token: string, params?: { status?: string; type?: string; page?: number; limit?: number }) => {
      const qs = new URLSearchParams()
      if (params?.status) qs.set('status', params.status)
      if (params?.type) qs.set('type', params.type)
      if (params?.page) qs.set('page', String(params.page))
      if (params?.limit) qs.set('limit', String(params.limit))
      return request<{ items: GdprAdminRequest[]; total: number; page: number; pages: number }>(
        `/gdpr/admin/requests?${qs}`, bearer(token))
    },

    adminUpdateRequest: (token: string, id: string, data: { status: string; notes?: string }) =>
      request<GdprRequest>(`/gdpr/admin/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        ...bearer(token),
      }),
  },

  consent: {
    current: (token: string) =>
      request<ConsentRecord[]>('/consent/current', bearer(token)),

    history: (token: string) =>
      request<ConsentRecord[]>('/consent/history', bearer(token)),

    record: (token: string, data: { type: string; version: string }) =>
      request<ConsentRecord>('/consent', { method: 'POST', body: JSON.stringify(data), ...bearer(token) }),

    revoke: (token: string, type: string) =>
      request<void>(`/consent/${type}`, { method: 'DELETE', ...bearer(token) }),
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

  storage: {
    getPresignedUploadUrl: (token: string, data: { folder: 'avatars' | 'thumbnails'; contentType: string; sizeBytes: number }) =>
      request<{ uploadUrl: string; key: string; publicUrl: string }>('/storage/presigned-url', {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),
  },

  admin: {
    getAuditLogs: (
      token: string,
      params?: { page?: number; limit?: number; actorId?: string; action?: string; resourceType?: string; dateFrom?: string; dateTo?: string },
    ) => {
      const qs = new URLSearchParams()
      if (params?.page) qs.set('page', String(params.page))
      if (params?.limit) qs.set('limit', String(params.limit))
      if (params?.actorId) qs.set('actorId', params.actorId)
      if (params?.action) qs.set('action', params.action)
      if (params?.resourceType) qs.set('resourceType', params.resourceType)
      if (params?.dateFrom) qs.set('dateFrom', params.dateFrom)
      if (params?.dateTo) qs.set('dateTo', params.dateTo)
      return request<{
        items: AuditLogEntry[]
        total: number
        page: number
        limit: number
      }>(`/admin/audit-logs?${qs}`, bearer(token))
    },
  },

  approvals: {
    request: (token: string, profileId: string, videoId: string) =>
      request<ParentalApprovalRequest>(`/users/me/profiles/${profileId}/approval-requests`, {
        method: 'POST',
        body: JSON.stringify({ videoId }),
        ...bearer(token),
      }),

    list: (token: string, status?: string) =>
      request<ParentalApprovalRequest[]>(
        `/users/me/approval-requests${status ? `?status=${status}` : ''}`,
        bearer(token),
      ),

    resolve: (token: string, requestId: string, action: 'APPROVED' | 'DENIED') =>
      request<ParentalApprovalRequest>(`/users/me/approval-requests/${requestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
        ...bearer(token),
      }),

    getStatus: (token: string, profileId: string, videoId: string) =>
      request<{ status: 'PENDING' | 'APPROVED' | 'DENIED' | null; requestId: string | null; requestedAt: string | null }>(
        `/users/me/profiles/${profileId}/approval-requests/${videoId}`,
        bearer(token),
      ),
  },

  subscriptions: {
    getPlans: () =>
      request<SubscriptionPlan[]>('/subscriptions/plans'),

    getMine: (token: string) =>
      request<UserSubscription | null>('/subscriptions/me', bearer(token)),

    checkout: (token: string, planId: string) =>
      request<{ url: string }>('/subscriptions/checkout', {
        method: 'POST',
        body: JSON.stringify({ planId }),
        ...bearer(token),
      }),

    portal: (token: string) =>
      request<{ url: string }>('/subscriptions/portal', {
        method: 'POST',
        ...bearer(token),
      }),
  },

  watchParties: {
    create: (token: string, playlistId: string) =>
      request<WatchPartyCreated>('/watch-parties', {
        method: 'POST',
        body: JSON.stringify({ playlistId }),
        ...bearer(token),
      }),

    getByCode: (code: string) =>
      request<WatchPartyInfo>(`/watch-parties/code/${encodeURIComponent(code)}`),
  },

  tvCast: {
    createSession: (deviceName?: string) =>
      request<TvSessionInfo>('/tv-cast/sessions', {
        method: 'POST',
        body: JSON.stringify({ deviceName }),
      }),

    getByCode: (code: string) =>
      request<TvSessionInfo>(`/tv-cast/sessions/code/${encodeURIComponent(code)}`),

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

  classrooms: {
    list: (token: string) =>
      request<ClassroomInfo[]>('/users/me/classrooms', bearer(token)),

    create: (token: string, data: { name: string; description?: string; ageGroup?: string }) =>
      request<ClassroomInfo>('/users/me/classrooms', {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    addMember: (token: string, classroomId: string, profileId: string) =>
      request<unknown>(`/users/me/classrooms/${classroomId}/members`, {
        method: 'POST',
        body: JSON.stringify({ profileId }),
        ...bearer(token),
      }),

    removeMember: (token: string, classroomId: string, profileId: string) =>
      request<void>(`/users/me/classrooms/${classroomId}/members/${profileId}`, {
        method: 'DELETE',
        ...bearer(token),
      }),

    delete: (token: string, classroomId: string) =>
      request<void>(`/users/me/classrooms/${classroomId}`, {
        method: 'DELETE',
        ...bearer(token),
      }),
  },

  support: {
    getCategories: () =>
      request<Array<{ value: string; label: string; icon: string }>>('/support/categories'),

    contact: (
      token: string,
      data: {
        category: string
        subject: string
        message: string
        childProfileId?: string
      },
    ) =>
      request<{ success: boolean; message: string; recipientsCount?: number }>('/support/contact', {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),
  },
}
