import { describe, it, expect } from 'vitest'
import { getViewingDenial, isOutsideBedtime, isWithinSchedule } from './viewing-policy'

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
})
