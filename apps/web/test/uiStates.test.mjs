import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

test('a route-level error boundary exists for the locale tree', () => {
  assert.ok(existsSync(new URL('../src/app/[locale]/error.tsx', import.meta.url)))
})

test('child favorites and history show an error state instead of a misleading empty state', () => {
  for (const p of ['app/[locale]/child/favorites/page.tsx', 'app/[locale]/child/history/page.tsx']) {
    const s = read(p)
    assert.match(s, /<LoadError/, p)
    assert.doesNotMatch(s, /\.catch\(\(\) => \{\}\)\s*\n\s*\.finally\(\(\) => setLoading\(false\)\)/, `${p} still swallows load errors`)
  }
})

test('parent playlist detail flags videos the child cannot play', () => {
  const s = read('app/[locale]/dashboard/playlists/[id]/page.tsx')
  assert.match(s, /embedStatus === 'UNAVAILABLE'/)
  assert.match(s, /Indisponible pour vos enfants/)
})
