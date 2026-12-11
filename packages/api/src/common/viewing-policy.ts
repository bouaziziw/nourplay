/**
 * Server-side source of truth for "may this child profile watch right now?".
 * Pure functions (injectable clock) so the rules are unit-testable and shared by every
 * endpoint that serves or records playback. Clients may mirror these rules for UX only.
 */

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

export type ViewingDenialReason = 'BLOCKED' | 'OUTSIDE_SCHEDULE' | 'BEDTIME'

export interface ViewingPolicyProfile {
  isViewingBlocked?: boolean | null
  viewingSchedule?: Record<string, string[]> | null
  bedtimeStart?: string | null
  bedtimeEnd?: string | null
}

export const VIEWING_DENIAL_MESSAGES: Record<ViewingDenialReason, string> = {
  BLOCKED: 'Le visionnage a été mis en pause par un parent.',
  OUTSIDE_SCHEDULE: 'Visionnage non autorisé en dehors des plages horaires configurées',
  BEDTIME: 'Mode coucher actif : le visionnage est suspendu pendant l’heure du coucher',
}

function hhmm(now: Date): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

export function isWithinSchedule(schedule: Record<string, string[]> | null | undefined, now = new Date()): boolean {
  if (!schedule) return true
  const slots = schedule[DAY_KEYS[now.getDay()]]
  if (!slots?.length) return false
  const current = hhmm(now)
  return slots.some((slot) => {
    const [start, end] = slot.split('-')
    return current >= start && current <= end
  })
}

/** True when `now` is NOT inside the bedtime window (i.e. watching is allowed). */
export function isOutsideBedtime(bedtimeStart?: string | null, bedtimeEnd?: string | null, now = new Date()): boolean {
  if (!bedtimeStart || !bedtimeEnd) return true
  const current = hhmm(now)
  if (bedtimeStart <= bedtimeEnd) {
    return current < bedtimeStart || current > bedtimeEnd
  }
  // Overnight window (e.g. 20:30 -> 07:00)
  return current < bedtimeStart && current > bedtimeEnd
}

/** Returns the first rule that denies viewing, or null when viewing is allowed. */
export function getViewingDenial(profile: ViewingPolicyProfile, now = new Date()): ViewingDenialReason | null {
  if (profile.isViewingBlocked) return 'BLOCKED'
  if (!isWithinSchedule(profile.viewingSchedule, now)) return 'OUTSIDE_SCHEDULE'
  if (!isOutsideBedtime(profile.bedtimeStart, profile.bedtimeEnd, now)) return 'BEDTIME'
  return null
}
