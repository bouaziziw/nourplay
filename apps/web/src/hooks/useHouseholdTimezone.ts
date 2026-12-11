'use client'

import { useEffect } from 'react'
import { api } from '../lib/api'

/**
 * Tells the server the parent's timezone so schedules/bedtime are evaluated in the family's
 * local time. Only mounted in the parent area (never from a child session), idempotent, and
 * a failure is silent: the server keeps its previous zone.
 */
export function useHouseholdTimezone(token: string | null) {
  useEffect(() => {
    if (!token) return
    let tz: string | undefined
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    } catch {
      return
    }
    if (!tz) return
    const key = `nourplay:tz-synced:${tz}`
    if (sessionStorage.getItem(key)) return
    api.users.updateTimezone(token, tz).then(() => sessionStorage.setItem(key, '1')).catch(() => {})
  }, [token])
}
