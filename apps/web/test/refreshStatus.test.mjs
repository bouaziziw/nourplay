import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyRefreshStatus } from '../src/lib/refreshStatus.ts'

test('only definitive rejections invalidate the session', () => {
  for (const s of [204, 400, 401, 403]) assert.equal(classifyRefreshStatus(s), 'invalid')
  for (const s of [429, 500, 502, 503, 504, 408]) assert.equal(classifyRefreshStatus(s), 'transient')
  assert.equal(classifyRefreshStatus(200), 'ok')
  assert.equal(classifyRefreshStatus(201), 'ok')
})
