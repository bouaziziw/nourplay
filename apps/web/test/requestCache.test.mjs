import test from 'node:test'
import assert from 'node:assert/strict'
import { cachedGet, invalidateRequestCache, isCacheablePath } from '../src/lib/requestCache.ts'

test('only slow-changing reads are cacheable', () => {
  assert.equal(isCacheablePath('/playlists'), true)
  assert.equal(isCacheablePath('/playlists/abc/videos?page=1&limit=30'), true)
  assert.equal(isCacheablePath('/users/me/profiles'), true)
  assert.equal(isCacheablePath('/users/me/limits'), true)
  assert.equal(isCacheablePath('/playlists/abc/import-jobs'), false)
  assert.equal(isCacheablePath('/auth/refresh'), false)
  assert.equal(isCacheablePath('/users/me/profiles/p1/daily-watch-time'), false)
})

test('concurrent identical reads share one request and reuse the result', async () => {
  invalidateRequestCache()
  let calls = 0
  const load = async () => { calls++; return { n: calls } }
  const [a, b] = await Promise.all([cachedGet('k', load), cachedGet('k', load)])
  assert.deepEqual(a, { n: 1 })
  assert.deepEqual(b, { n: 1 })
  assert.deepEqual(await cachedGet('k', load), { n: 1 })
  assert.equal(calls, 1)
})

test('a write (invalidate) forces the next read to hit the network', async () => {
  invalidateRequestCache()
  let calls = 0
  const load = async () => ({ n: ++calls })
  await cachedGet('k2', load)
  invalidateRequestCache()
  assert.deepEqual(await cachedGet('k2', load), { n: 2 })
})

test('entries expire and failures are not cached', async () => {
  invalidateRequestCache()
  let t = 0
  let calls = 0
  const load = async () => ({ n: ++calls })
  await cachedGet('k3', load, () => t)
  t = 25_000
  assert.deepEqual(await cachedGet('k3', load, () => t), { n: 2 })
  let fails = 0
  const bad = async () => { fails++; throw new Error('boom') }
  await assert.rejects(cachedGet('k4', bad))
  await assert.rejects(cachedGet('k4', bad))
  assert.equal(fails, 2)
})

test('callers cannot corrupt the cache by mutating a result', async () => {
  invalidateRequestCache()
  const first = await cachedGet('k5', async () => ({ items: [1] }))
  first.items.push(2)
  assert.deepEqual(await cachedGet('k5', async () => ({ items: [] })), { items: [1] })
})
