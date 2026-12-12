import { describe, it, expect } from 'vitest'
import { getViewingDenial, isDailyLimitReached, isOutsideBedtime, isValidTimeZone, isWithinSchedule, startOfLocalDay } from './viewing-policy'

// 2026-12-09 is a Wednesday
const at = (hh: number, mm = 0) => new Date(2026, 11, 9, hh, mm)

describe('viewing-policy', () => {
  it('allows viewing when nothing is configured', () => {
    expect(getViewingDenial({}, at(12))).toBeNull()
  })

  it('blocked profile is denied first, whatever the schedule', () => {
    expect(getViewingDenial({ isViewingBlocked: true, viewingSchedule: { wed: ['00:00-23:59'] } }, at(12))).toBe('BLOCKED')
  })

  it('schedule: allows inside a slot, denies outside and on days without slots', () => {
    const schedule = { wed: ['16:00-18:00'] }
    expect(isWithinSchedule(schedule, at(17))).toBe(true)
    expect(isWithinSchedule(schedule, at(19))).toBe(false)
    expect(getViewingDenial({ viewingSchedule: schedule }, at(19))).toBe('OUTSIDE_SCHEDULE')
    expect(isWithinSchedule({ thu: ['16:00-18:00'] }, at(17))).toBe(false)
  })

  it('bedtime: same-day window', () => {
    expect(isOutsideBedtime('13:00', '15:00', at(14))).toBe(false)
    expect(isOutsideBedtime('13:00', '15:00', at(16))).toBe(true)
  })

  it('bedtime: overnight window', () => {
    expect(isOutsideBedtime('20:30', '07:00', at(22))).toBe(false)
    expect(isOutsideBedtime('20:30', '07:00', at(6, 30))).toBe(false)
    expect(isOutsideBedtime('20:30', '07:00', at(12))).toBe(true)
    expect(getViewingDenial({ bedtimeStart: '20:30', bedtimeEnd: '07:00' }, at(21))).toBe('BEDTIME')
  })

  describe('household timezone', () => {
    // 2026-12-14 (Monday) 15:30 UTC = 16:30 Paris (UTC+1) = 10:30 New York = Tuesday 00:30 Tokyo
    const instant = new Date('2026-12-14T15:30:00Z')

    it('evaluates the schedule in the household zone, not the server clock', () => {
      const schedule = { mon: ['16:00-18:00'] }
      expect(isWithinSchedule(schedule, instant, 'Europe/Paris')).toBe(true)
      expect(isWithinSchedule(schedule, instant, 'America/New_York')).toBe(false)
      expect(isWithinSchedule(schedule, instant, 'UTC')).toBe(false)
    })

    it('uses the local weekday of the zone (day boundary)', () => {
      expect(isWithinSchedule({ tue: ['00:00-01:00'] }, instant, 'Asia/Tokyo')).toBe(true)
      expect(isWithinSchedule({ mon: ['00:00-23:59'] }, instant, 'Asia/Tokyo')).toBe(false)
    })

    it('applies bedtime in the household zone, including midnight as 00:xx', () => {
      expect(isOutsideBedtime('20:30', '07:00', instant, 'Asia/Tokyo')).toBe(false) // 00:30 local
      expect(isOutsideBedtime('20:30', '07:00', instant, 'Europe/Paris')).toBe(true) // 16:30 local
    })

    it('getViewingDenial threads the zone through', () => {
      expect(getViewingDenial({ viewingSchedule: { mon: ['16:00-18:00'] } }, instant, 'Europe/Paris')).toBeNull()
      expect(getViewingDenial({ viewingSchedule: { mon: ['16:00-18:00'] } }, instant, 'UTC')).toBe('OUTSIDE_SCHEDULE')
    })

    it('falls back to the server clock when the zone is missing or invalid', () => {
      const local = new Date(2026, 11, 9, 17, 0) // Wednesday 17:00 server-local
      expect(isWithinSchedule({ wed: ['16:00-18:00'] }, local, null)).toBe(true)
      expect(isWithinSchedule({ wed: ['16:00-18:00'] }, local, 'Not/AZone')).toBe(true)
    })

    it('validates IANA zones', () => {
      expect(isValidTimeZone('Europe/Paris')).toBe(true)
      expect(isValidTimeZone('Not/AZone')).toBe(false)
      expect(isValidTimeZone('')).toBe(false)
      expect(isValidTimeZone(42)).toBe(false)
    })
  })

  describe('daily limit', () => {
    it('matches the client rule: whole minutes >= limit, null/0 = unlimited', () => {
      expect(isDailyLimitReached(30, 30 * 60)).toBe(true)
      expect(isDailyLimitReached(30, 30 * 60 - 1)).toBe(false)
      expect(isDailyLimitReached(null, 99999)).toBe(false)
      expect(isDailyLimitReached(0, 99999)).toBe(false)
    })

    it('is the last rule: block, schedule and bedtime win', () => {
      expect(getViewingDenial({ dailyLimitMin: 10, watchedTodaySec: 600 })).toBe('DAILY_LIMIT')
      expect(getViewingDenial({ isViewingBlocked: true, dailyLimitMin: 10, watchedTodaySec: 600 })).toBe('BLOCKED')
      expect(getViewingDenial({ dailyLimitMin: 10, watchedTodaySec: 599 })).toBeNull()
    })

    it('computes the start of the day in the household zone', () => {
      const instant = new Date('2026-12-14T23:30:00Z') // Tue 00:30 in Paris (UTC+1), still Mon 18:30 in New York
      expect(startOfLocalDay(instant, 'Europe/Paris').toISOString()).toBe('2026-12-14T23:00:00.000Z') // Tue 00:00 Paris
      expect(startOfLocalDay(instant, 'UTC').toISOString()).toBe('2026-12-14T00:00:00.000Z')
      expect(startOfLocalDay(instant, 'America/New_York').toISOString()).toBe('2026-12-14T05:00:00.000Z') // Mon 00:00 NY (UTC-5)
    })
  })
})
