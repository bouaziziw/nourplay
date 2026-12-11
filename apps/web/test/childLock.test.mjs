import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// Regression: starting a child session must re-lock the parent area (otherwise a child can open /dashboard).
for (const file of ['src/app/[locale]/child/page.tsx', 'src/app/[locale]/dashboard/page.tsx']) {
  test(`${file} locks parent mode before starting a child session`, () => {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    const setCalls = [...src.matchAll(/(setSession|setChildSession)\(\{/g)].map(m => m.index)
    assert.ok(setCalls.length > 0)
    for (const idx of setCalls) {
      const before = src.slice(Math.max(0, idx - 400), idx)
      assert.match(before, /lockParentMode\(\)/)
    }
  })
}
