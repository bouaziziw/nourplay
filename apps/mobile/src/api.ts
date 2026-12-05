import Constants from 'expo-constants'

const metroHost = Constants.expoConfig?.hostUri?.replace(/:\d+$/, '')
const API_URL = process.env.EXPO_PUBLIC_API_URL
  || (metroHost ? `http://${metroHost}:4000/api/v1` : 'http://localhost:4000/api/v1')

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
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
      const body = await res.json().catch(() => ({})) as { message?: string | string[] }
      const msg = Array.isArray(body.message) ? body.message.join('\n') : body.message
      throw new ApiError(res.status, msg ?? res.statusText)
    }
    if (res.status === 204) return undefined as T
    return res.json() as Promise<T>
  } finally {
    clearTimeout(timeoutId)
  }
}

function bearer(token: string): { headers: Record<string, string> } {
  return { headers: { Authorization: `Bearer ${token}` } }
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
  createdAt: string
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

export interface PlaylistDetail {
  id: string
  name: string
  description: string | null
  visibility: string
  targetAgeGroup: string[]
  languages: string[]
  shareToken?: string | null
  scheduledPublishAt: string | null
  createdAt: string
  playlistVideos: PlaylistVideo[]
}

export interface PlaylistSummary {
  id: string
  name: string
  description: string | null
  visibility: string
  targetAgeGroup?: string[]
  languages?: string[]
  shareToken?: string | null
  scheduledPublishAt?: string | null
  _count: { playlistVideos: number }
  playlistVideos?: { video: { id: string; title: string; thumbnailUrl: string | null } }[]
  importedVideoCount?: number
  pendingValidationCount?: number
  skippedVideoCount?: number
  validationQueueFailedCount?: number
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
  video: { id: string; title: string; thumbnailUrl: string | null }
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
  playlists: { current: number; max: number | null }
}

// ── API client ────────────────────────────────────────────────────────────────

export const api = {
  auth: {
    verifyParentPassword: (token: string, password: string) =>
      request<{ verified: true }>('/auth/verify-parent-password', {
        method: 'POST',
        body: JSON.stringify({ password }),
        ...bearer(token),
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
      data: { videoId: string; durationWatchedSec: number; completed: boolean },
    ) =>
      request<{ id: string }>(`/users/me/profiles/${profileId}/history`, {
        method: 'POST',
        body: JSON.stringify(data),
        ...bearer(token),
      }),

    notifySessionExpired: (token: string, profileId: string) =>
      request<{ notified: boolean }>(`/users/me/profiles/${profileId}/session-expired`, {
        method: 'POST',
        ...bearer(token),
      }),
  },

  playlists: {
    list: (token: string) =>
      request<PlaylistSummary[]>('/playlists', bearer(token)),

    getById: (token: string, id: string) =>
      request<PlaylistDetail>(`/playlists/${id}`, bearer(token)),

    create: (
      token: string,
      data: {
        name: string
        description?: string
        visibility?: 'PRIVATE' | 'SHARED_USERS' | 'SHARED_LINK'
        targetAgeGroup?: string[]
        languages?: string[]
        importExternalPlaylist?: boolean
        externalPlaylistUrl?: string
      },
    ) =>
      request<PlaylistSummary>('/playlists', {
        method: 'POST',
        body: JSON.stringify(data),
        timeoutMs: data.importExternalPlaylist ? 60000 : 15000,
        ...bearer(token),
      }),

    update: (
      token: string,
      id: string,
      data: {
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
}
