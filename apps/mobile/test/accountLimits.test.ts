import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMoveBlockedByLimit, isPlaylistLimitReached, isProfileLimitReached, playlistCountFor } from '../src/utils/accountLimits.ts'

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

test('moving a playlist: a full target profile is blocked, its own profile never is', () => {
  const l = free(2, { a: 5, b: 1 })
  assert.equal(isMoveBlockedByLimit(l, 'a', 'b'), true, 'moving into a full profile is refused')
  assert.equal(isMoveBlockedByLimit(l, 'b', 'a'), false, 'moving into a profile with room is fine')
  assert.equal(isMoveBlockedByLimit(l, 'a', 'a'), false, 'a playlist already in the full profile can still be edited')
  assert.equal(isMoveBlockedByLimit(l, '', 'a'), false)
  assert.equal(isMoveBlockedByLimit(null, 'a', 'b'), false, 'unknown limits never block: the server decides')
})

test('mobile/TV edit screen disables a full profile and guards the save', () => {
  const s = src('screens/parent/ParentPlaylistEditScreen.tsx')
  assert.match(s, /isMoveBlockedByLimit\(limits, p\.id, originalProfileId\)/)
  assert.match(s, /onPress=\{\(\) => \{ if \(!full\) setProfileId\(p\.id\) \}\}/)
  assert.match(s, /if \(isMoveBlockedByLimit\(limits, profileId, originalProfileId\)\)/)
})

test('mobile/TV blocked view shows the exact server reason, not always "pause parentale"', () => {
  const rt = src('components/ChildRealtime.tsx')
  assert.match(rt, /viewingDenial: profile\.viewingDenial \?\? null/)
  assert.match(rt, /VIEWING_DENIAL_COPY\[childCtx\?\.session\?\.viewingDenial \?\? 'BLOCKED'\]/)
  assert.doesNotMatch(rt, /Visionnage interrompu<\/Text>/)
})

test('"Qui regarde ?" shows no profile picture on mobile/TV', () => {
  const s = src('screens/child/ProfileSelectorScreen.tsx')
  assert.doesNotMatch(s, /OptimizedImage/)
  assert.doesNotMatch(s, /avatarKey/)
  assert.match(s, /Qui regarde \?/)
})
