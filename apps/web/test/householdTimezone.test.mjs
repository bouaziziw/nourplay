import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

test('household timezone is only synced from the unlocked parent dashboard', () => {
  const layout = read('app/[locale]/dashboard/layout.tsx')
  assert.match(layout, /useHouseholdTimezone\(parentModeUnlocked \? token : null\)/)
  for (const p of ['app/[locale]/child/layout.tsx', 'app/[locale]/child/page.tsx']) {
    assert.doesNotMatch(read(p), /useHouseholdTimezone|updateTimezone/, `${p} must not set the household zone`)
  }
})
