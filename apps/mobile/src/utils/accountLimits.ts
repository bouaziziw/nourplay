import type { AccountLimits } from '../api'

/** Pure quota helpers: the server stays the authority, these only drive the UI state. */
export function isProfileLimitReached(limits: AccountLimits | null): boolean {
  return !!limits && limits.profiles.max != null && limits.profiles.current >= limits.profiles.max
}

export function isPlaylistLimitReached(limits: AccountLimits | null, profileId: string | undefined): boolean {
  if (!limits || !profileId || limits.playlists.max == null) return false
  return (limits.playlists.byProfile?.[profileId] ?? 0) >= limits.playlists.max
}

export function playlistCountFor(limits: AccountLimits | null, profileId: string): number {
  return limits?.playlists.byProfile?.[profileId] ?? 0
}
