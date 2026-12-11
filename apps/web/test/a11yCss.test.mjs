import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8')

test('global CSS honours prefers-reduced-motion', () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/)
})

test('global CSS gives coarse pointers 44px touch targets', () => {
  assert.match(css, /@media \(pointer: coarse\)[\s\S]*min-height: 44px/)
})

test('icon-only buttons keep an accessible name', () => {
  for (const f of ['AddToFavoritesModal', 'AddToPlaylistModal', 'AvatarPicker']) {
    const s = readFileSync(new URL(`../src/components/${f}.tsx`, import.meta.url), 'utf8')
    assert.match(s, /aria-label="Fermer"/, f)
  }
})
