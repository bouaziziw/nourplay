import type { AccountLimits } from '../api'

/** Pure quota helpers: the server stays the authority, these only drive the UI state. */
export function isProfileLimitReached(limits: AccountLimits | null): boolean {
  return !!limits && limits.profiles.max != null && limits.profiles.current >= limits.profiles.max
}

export function isPlaylistLimitReached(limits: AccountLimits | null, profileId: string | undefined): boolean {
  if (!limits || !profileId || limits.playlists.max == null) return false
  return (limits.playlists.byProfile?.[profileId] ?? 0) >= limits.playlists.max
}

/**
 * Moving a playlist to another profile adds one to that profile's count, so a profile already at the
 * limit is not a valid target. The playlist's own current profile is never "full" for itself.
 * The server stays the authority; this only disables the choice before the user submits.
 */
export function isMoveBlockedByLimit(
  limits: AccountLimits | null,
  targetProfileId: string | undefined,
  currentProfileId: string | undefined,
): boolean {
  if (!targetProfileId || targetProfileId === currentProfileId) return false
  return isPlaylistLimitReached(limits, targetProfileId)
}

export function playlistCountFor(limits: AccountLimits | null, profileId: string): number {
  return limits?.playlists.byProfile?.[profileId] ?? 0
}
