import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PARENT_ACTIVITY_WINDOW_MS,
  hasRecentUserInteraction,
  markUserInteraction,
  resetUserInteractionForTests,
} from '../src/lib/parentActivity.ts'

test('no interaction yet: background polling is never flagged as parent activity', () => {
  resetUserInteractionForTests()
  assert.equal(hasRecentUserInteraction(1_000_000), false)
})

test('a recent interaction is flagged, an idle page is not (unattended dashboard re-locks)', () => {
  resetUserInteractionForTests()
  markUserInteraction(1_000_000)
  assert.equal(hasRecentUserInteraction(1_000_000 + PARENT_ACTIVITY_WINDOW_MS), true)
  assert.equal(hasRecentUserInteraction(1_000_000 + PARENT_ACTIVITY_WINDOW_MS + 1), false)
})
