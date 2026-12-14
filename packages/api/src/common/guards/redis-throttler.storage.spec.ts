import { describe, it, expect } from 'vitest'
import { RedisThrottlerStorage } from './redis-throttler.storage'

/** Minimal in-memory stand-in for the ioredis commands the storage uses. */
function fakeRedis(status = 'ready') {
  const data = new Map<string, { v: string; exp: number }>()
  const live = (k: string) => {
    const e = data.get(k)
    if (e && e.exp !== 0 && e.exp <= Date.now()) data.delete(k)
    return data.get(k)
  }
  const client = {
    status,
    pttl: async (k: string) => { const e = live(k); return !e ? -2 : e.exp === 0 ? -1 : e.exp - Date.now() },
    pexpire: async (k: string, ms: number) => { const e = live(k); if (e) e.exp = Date.now() + ms; return 1 },
    set: async (k: string, v: string, _px: string, ms: number) => { data.set(k, { v, exp: Date.now() + ms }); return 'OK' },
    multi: () => {
      const ops: Array<() => Promise<unknown>> = []
      const chain = {
        incr: (k: string) => { ops.push(async () => { const e = live(k) ?? { v: '0', exp: 0 }; e.v = String(Number(e.v) + 1); data.set(k, e); return Number(e.v) }); return chain },
        pttl: (k: string) => { ops.push(() => client.pttl(k)); return chain },
        exec: async () => Promise.all(ops.map(async (op) => [null, await op()])),
      }
      return chain
    },
  }
  return client
}

describe('RedisThrottlerStorage', () => {
  it('counts hits across storage instances sharing one Redis (multi-instance)', async () => {
    const redis = fakeRedis()
    const a = new RedisThrottlerStorage(redis as never)
    const b = new RedisThrottlerStorage(redis as never)
    const r1 = await a.increment('ip1', 60_000, 2, 0, 'default')
    const r2 = await b.increment('ip1', 60_000, 2, 0, 'default')
    const r3 = await a.increment('ip1', 60_000, 2, 0, 'default')
    expect([r1.totalHits, r2.totalHits, r3.totalHits]).toEqual([1, 2, 3])
    expect(r2.isBlocked).toBe(false)
    expect(r3.isBlocked).toBe(true)
  })

  it('keeps separate buckets per key', async () => {
    const s = new RedisThrottlerStorage(fakeRedis() as never)
    await s.increment('a', 60_000, 1, 0, 'default')
    expect((await s.increment('b', 60_000, 1, 0, 'default')).totalHits).toBe(1)
  })

  it('falls back to a local counter when Redis is down (fail-open, still limited)', async () => {
    const s = new RedisThrottlerStorage(fakeRedis('end') as never)
    const hits = []
    for (let i = 0; i < 3; i++) hits.push(await s.increment('k', 60_000, 2, 0, 'default'))
    expect(hits.map((h) => h.isBlocked)).toEqual([false, false, true])
  })

  it('falls back when a Redis command throws', async () => {
    const broken = { ...fakeRedis(), multi: () => { throw new Error('boom') } }
    const s = new RedisThrottlerStorage(broken as never)
    expect((await s.increment('k', 60_000, 5, 0, 'default')).totalHits).toBe(1)
  })
})
