import { useEffect, useRef } from 'react'
import { api } from '../api'

/**
 * Tells the server the parent's timezone so schedules/bedtime are evaluated in the family's
 * local time. Call it only from the parent area (never from a child session). Idempotent per
 * app run; a failure is silent and the server keeps its previous zone.
 */
export function useHouseholdTimezone(token: string | null | undefined) {
  const syncedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!token) return
    let tz: string | undefined
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    } catch {
      return
    }
    if (!tz || syncedRef.current === tz) return
    api.users
      .updateTimezone(token, tz)
      .then(() => {
        syncedRef.current = tz as string
      })
      .catch(() => {})
  }, [token])
}
