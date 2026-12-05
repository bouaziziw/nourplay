import { describe, it, expect } from 'vitest'
import { formatRedisError, isRedisReady } from './bull.module'

describe('BullModule helpers', () => {
  it('formats standard errors and AggregateError without blank messages', () => {
    expect(formatRedisError(new Error('Connection timeout'))).toBe('Connection timeout')

    const sub1 = Object.assign(new Error(''), { code: 'ECONNREFUSED', address: '127.0.0.1', port: 6379 })
    const sub2 = Object.assign(new Error(''), { code: 'ECONNREFUSED', address: '::1', port: 6379 })
    const agg = new AggregateError([sub1, sub2], '')
    expect(formatRedisError(agg)).toBe('ECONNREFUSED (127.0.0.1:6379); ECONNREFUSED (::1:6379)')

    expect(formatRedisError('plain string')).toBe('plain string')
  })

  it('checks Redis readiness safely for real and mocked clients', () => {
    expect(isRedisReady(null)).toBe(false)
    expect(isRedisReady(undefined)).toBe(false)
    expect(isRedisReady({})).toBe(true) // Mocked ioredis without .status
    expect(isRedisReady({ status: 'ready' })).toBe(true)
    expect(isRedisReady({ status: 'reconnecting' })).toBe(false)
    expect(isRedisReady({ status: 'wait' })).toBe(false)
  })
})
