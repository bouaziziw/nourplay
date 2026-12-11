import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

describe('household timezone sync', () => {
  it('runs only when parent mode is unlocked', () => {
    const nav = readFileSync(new URL('../src/navigation/AppNavigator.tsx', import.meta.url), 'utf8')
    assert.match(nav, /useHouseholdTimezone\(auth\?\.parentModeUnlocked \? auth\.token : null\)/)
  })
})
