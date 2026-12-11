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

/** True when `tz` is an IANA zone the runtime knows (e.g. "Europe/Paris"). */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz.length === 0 || tz.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** Weekday index (0 = Sunday) and "HH:mm" of `now` in `timeZone`; server local time when no zone is set. */
function clock(now: Date, timeZone?: string | null): { day: number; hhmm: string } {
  if (timeZone && isValidTimeZone(timeZone)) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now)
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
    return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')), hhmm: `${get('hour')}:${get('minute')}` }
  }
  return {
    day: now.getDay(),
    hhmm: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
  }
}

export function isWithinSchedule(
  schedule: Record<string, string[]> | null | undefined,
  now = new Date(),
  timeZone?: string | null,
): boolean {
  if (!schedule) return true
  const { day, hhmm: current } = clock(now, timeZone)
  const slots = schedule[DAY_KEYS[day]]
  if (!slots?.length) return false
  return slots.some((slot) => {
    const [start, end] = slot.split('-')
    return current >= start && current <= end
  })
}

/** True when `now` is NOT inside the bedtime window (i.e. watching is allowed). */
export function isOutsideBedtime(
  bedtimeStart?: string | null,
  bedtimeEnd?: string | null,
  now = new Date(),
  timeZone?: string | null,
): boolean {
  if (!bedtimeStart || !bedtimeEnd) return true
  const { hhmm: current } = clock(now, timeZone)
  if (bedtimeStart <= bedtimeEnd) {
    return current < bedtimeStart || current > bedtimeEnd
  }
  // Overnight window (e.g. 20:30 -> 07:00)
  return current < bedtimeStart && current > bedtimeEnd
}

/** Returns the first rule that denies viewing, or null when viewing is allowed. */
export function getViewingDenial(
  profile: ViewingPolicyProfile,
  now = new Date(),
  timeZone?: string | null,
): ViewingDenialReason | null {
  if (profile.isViewingBlocked) return 'BLOCKED'
  if (!isWithinSchedule(profile.viewingSchedule, now, timeZone)) return 'OUTSIDE_SCHEDULE'
  if (!isOutsideBedtime(profile.bedtimeStart, profile.bedtimeEnd, now, timeZone)) return 'BEDTIME'
  return null
}
