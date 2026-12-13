'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, type AccountLimits, type ProfileSummary } from '../lib/api'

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

export function useAccountLimits(token: string | null | undefined) {
  const [limits, setLimits] = useState<AccountLimits | null>(null)
  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const [l, p] = await Promise.all([api.users.getLimits(token), api.users.profiles(token)])
      setLimits(l)
      setProfiles(p)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger vos profils.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void reload()
  }, [reload])

  return { limits, profiles, loading, error, reload }
}
