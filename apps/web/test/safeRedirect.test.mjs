import test from 'node:test'
import assert from 'node:assert/strict'
import { safeRedirectPath } from '../src/lib/safeRedirect.ts'

const FB = '/fr/child'

test('accepte les chemins internes', () => {
  assert.equal(safeRedirectPath('/fr/dashboard', FB), '/fr/dashboard')
  assert.equal(safeRedirectPath('/fr/dashboard?tab=1#x', FB), '/fr/dashboard?tab=1#x')
})

for (const v of [
  'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'https://evil.example',
  '//evil.example', '/\\evil.example', '\\\\evil.example', '/\t/evil.example', 'evil', '', ' /fr',
]) {
  test(`refuse ${JSON.stringify(v)}`, () => {
    assert.equal(safeRedirectPath(v, FB), FB)
  })
}

test('repli si absent', () => {
  assert.equal(safeRedirectPath(null, FB), FB)
})
