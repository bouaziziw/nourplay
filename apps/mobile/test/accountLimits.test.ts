import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isPlaylistLimitReached, isProfileLimitReached, playlistCountFor } from '../src/utils/accountLimits.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = (p: string) => fs.readFileSync(path.join(here, '../src', p), 'utf8')

const free = (profilesCurrent: number, byProfile: Record<string, number> = {}) => ({
  planSlug: 'free',
  profiles: { current: profilesCurrent, max: 2 },
  playlists: { current: Object.values(byProfile).reduce((a, b) => a + b, 0), max: 5, perProfile: true, byProfile },
})

test('free plan: the 3rd profile is blocked, the 2nd is allowed', () => {
  assert.equal(isProfileLimitReached(free(1)), false)
  assert.equal(isProfileLimitReached(free(2)), true)
})

test('playlist quota is per profile, not per account', () => {
  const l = free(2, { a: 5, b: 1 })
  assert.equal(isPlaylistLimitReached(l, 'a'), true)
  assert.equal(isPlaylistLimitReached(l, 'b'), false)
  assert.equal(isPlaylistLimitReached(l, 'unknown'), false)
  assert.equal(playlistCountFor(l, 'a'), 5)
})

test('premium (no max) is never limited; unknown limits never block (server decides)', () => {
  const premium = { planSlug: 'premium', profiles: { current: 50, max: null }, playlists: { current: 90, max: null } }
  assert.equal(isProfileLimitReached(premium), false)
  assert.equal(isPlaylistLimitReached(premium, 'a'), false)
  assert.equal(isProfileLimitReached(null), false)
  assert.equal(isPlaylistLimitReached(null, 'a'), false)
  assert.equal(isPlaylistLimitReached(free(1, { a: 5 }), undefined), false)
})

test('create-playlist screen requires a profile, redirects when none, and disables at the quota', () => {
  const s = src('screens/parent/ParentPlaylistEditScreen.tsx')
  assert.match(s, /navigation\.replace\('ParentProfileEdit', \{ fromPlaylist: true \}\)/)
  assert.match(s, /api\.playlists\.create\(auth\.token, \{\s*profileId,/)
  assert.match(s, /disabled=\{saving \|\| playlistLimitReached \|\| metaLoading \|\| !profileId\}/)
  assert.match(s, /Limite atteinte : \{limits\?\.playlists\.max\} playlists maximum par profil/)
})

test('create-profile screen disables at the free limit and returns to playlist creation', () => {
  const s = src('screens/parent/ParentProfileEditScreen.tsx')
  assert.match(s, /disabled=\{saving \|\| profileLimitReached\}/)
  assert.match(s, /navigation\.replace\('ParentPlaylistEdit'\)/)
})

test('TV (Android TV build) shares these screens and uses focusable controls', () => {
  const s = src('screens/parent/ParentPlaylistEditScreen.tsx')
  assert.match(s, /hasTVPreferredFocus=\{isTV && selected\}/)
})
