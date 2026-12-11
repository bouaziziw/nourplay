/**
 * Server-side source of truth for "may this child profile watch right now?".
 * Pure functions (injectable clock) so the rules are unit-testable and shared by every
 * endpoint that serves or records playback. Clients may mirror these rules for UX only.
 */

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

export type ViewingDenialReason = 'BLOCKED' | 'OUTSIDE_SCHEDULE' | 'BEDTIME' | 'DAILY_LIMIT'

export interface ViewingPolicyProfile {
  isViewingBlocked?: boolean | null
  viewingSchedule?: Record<string, string[]> | null
  bedtimeStart?: string | null
  bedtimeEnd?: string | null
  /** Daily limit in minutes; null/0 = unlimited. */
  dailyLimitMin?: number | null
  /** Seconds already watched today (caller computes it from `startOfLocalDay`). */
  watchedTodaySec?: number | null
}

export const VIEWING_DENIAL_MESSAGES: Record<ViewingDenialReason, string> = {
  BLOCKED: 'Le visionnage a été mis en pause par un parent.',
  OUTSIDE_SCHEDULE: 'Visionnage non autorisé en dehors des plages horaires configurées',
  BEDTIME: 'Mode coucher actif : le visionnage est suspendu pendant l’heure du coucher',
  DAILY_LIMIT: 'Limite de temps quotidienne atteinte',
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

/** Same rule as the clients: whole minutes watched >= limit; null or <= 0 means no limit. */
export function isDailyLimitReached(dailyLimitMin: number | null | undefined, watchedSec: number): boolean {
  if (dailyLimitMin == null || dailyLimitMin <= 0) return false
  return Math.floor(watchedSec / 60) >= dailyLimitMin
}

/**
 * Start (00:00) of the current day in `timeZone` (server local day when unset), as an instant.
 * Off by at most the DST shift on the two transition days of the year.
 */
export function startOfLocalDay(now = new Date(), timeZone?: string | null): Date {
  if (!timeZone || !isValidTimeZone(timeZone)) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate())
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const localAsUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'))
  const offsetMs = localAsUtc - Math.floor(now.getTime() / 1000) * 1000
  return new Date(Date.UTC(n('year'), n('month') - 1, n('day')) - offsetMs)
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
  if (isDailyLimitReached(profile.dailyLimitMin, profile.watchedTodaySec ?? 0)) return 'DAILY_LIMIT'
  return null
}
