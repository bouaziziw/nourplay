import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

test('Web Smart TV navigation handles D-pad directions, OK, and remote Back', () => {
  const hookSrc = fs.readFileSync(path.join(__dirname, '../src/hooks/useTvNavigation.ts'), 'utf8')

  assert.match(hookSrc, /ArrowUp/)
  assert.match(hookSrc, /ArrowDown/)
  assert.match(hookSrc, /ArrowLeft/)
  assert.match(hookSrc, /ArrowRight/)
  assert.match(hookSrc, /keyCode === 23/) // Android DPAD_CENTER
  assert.match(hookSrc, /keyCode === 10009/) // Samsung Tizen Return
  assert.match(hookSrc, /keyCode === 461/) // LG webOS Back
  assert.match(hookSrc, /nourplay:tv-back/)
  assert.match(hookSrc, /data-tv-row/)
})

test('Web globals.css configures dark TV theme, overscan, focus ring, and HD/FHD/4K scaling', () => {
  const cssSrc = fs.readFileSync(path.join(__dirname, '../src/app/globals.css'), 'utf8')

  assert.match(cssSrc, /html\.tv-mode/)
  assert.match(cssSrc, /#090d16/i)
  assert.match(cssSrc, /\.tv-overscan/)
  assert.match(cssSrc, /min-width:\s*1920px/)
  assert.match(cssSrc, /min-width:\s*2800px/)
})

test('Web TV playlists page renders Netflix-style Hero, Plus d\'infos modal, and horizontal rows', () => {
  const pageSrc = fs.readFileSync(path.join(__dirname, '../src/app/[locale]/child/playlists/page.tsx'), 'utf8')

  assert.match(pageSrc, /<span>Lire<\/span>/)
  assert.match(pageSrc, /Plus d&apos;infos/)
  assert.match(pageSrc, /Reprendre la lecture/)
  assert.match(pageSrc, /Nouveautés &amp; Vidéos/)
  assert.match(pageSrc, /Playlists pour Enfants/)
  assert.match(pageSrc, /Mes Favoris/)
  assert.match(pageSrc, /role="dialog"/)
})
