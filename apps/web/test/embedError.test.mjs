import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyEmbedError, parseYouTubeErrorMessage } from '../src/lib/embedError.ts'

test('classifyEmbedError: 101/150 are permanent embed-disabled', () => {
  for (const c of [101, 150, '150']) {
    const r = classifyEmbedError(c)
    assert.equal(r.kind, 'embed-disabled')
    assert.equal(r.permanent, true)
  }
  assert.equal(classifyEmbedError(100).kind, 'removed')
  assert.equal(classifyEmbedError(2).kind, 'invalid')
  assert.equal(classifyEmbedError(5).permanent, false)
})

test('parseYouTubeErrorMessage only trusts YouTube origins', () => {
  const msg = JSON.stringify({ event: 'onError', info: 150 })
  assert.equal(parseYouTubeErrorMessage('https://www.youtube.com', msg), 150)
  assert.equal(parseYouTubeErrorMessage('https://evil.example.com', msg), null)
  assert.equal(parseYouTubeErrorMessage('https://www.youtube.com', 'garbage'), null)
  assert.equal(parseYouTubeErrorMessage('https://www.youtube.com', JSON.stringify({ event: 'onReady' })), null)
})
