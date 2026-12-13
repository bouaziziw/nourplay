import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

test('new playlist page sends a profileId, redirects without profile, disables at the quota', () => {
  const s = read('app/[locale]/dashboard/playlists/new/page.tsx')
  assert.match(s, /api\.playlists\.create\(token, \{\s*profileId,/)
  assert.match(s, /router\.replace\(`\/\$\{locale\}\/dashboard\/profiles\/new\?from=playlist`\)/)
  assert.match(s, /disabled=\{saving \|\| limitsLoading \|\| limitReached \|\| !profileId\}/)
  assert.match(s, /Limite atteinte : \{playlistMax\} playlists maximum par profil/)
})

test('new profile page disables creation at the free limit and returns to playlist creation', () => {
  const s = read('app/[locale]/dashboard/profiles/new/page.tsx')
  assert.match(s, /disabled=\{saving \|\| profileLimitReached\}/)
  assert.match(s, /fromPlaylist \? `\/\$\{locale\}\/dashboard\/playlists\/new`/)
  assert.match(s, /Limite atteinte : \{limits\?\.profiles\.max\} profils maximum/)
})

test('verify-email page distinguishes expired, invalid and already-active links', () => {
  const s = read('app/[locale]/auth/verify-email/page.tsx')
  assert.match(s, /ACCOUNT_ALREADY_ACTIVE/)
  assert.match(s, /TOKEN_EXPIRED/)
})

test('limit helpers treat max=null as unlimited and are per profile', () => {
  const s = read('hooks/useAccountLimits.ts')
  assert.match(s, /limits\.playlists\.max == null/)
  assert.match(s, /byProfile\?\.\[profileId\]/)
})

test('edit playlist page requires a profile and sends profileId when saving', () => {
  const s = read('app/[locale]/dashboard/playlists/[id]/edit/page.tsx')
  assert.match(s, /setProfileId\(pl\.profileId \?\? ''\)/)
  assert.match(s, /if \(!profileId\) \{/)
  assert.match(s, /api\.playlists\.update\(token, id, \{\s*profileId,/)
})

test('parent history requests carry the parent token and re-lock on PARENT_UNLOCK_REQUIRED', () => {
  const s = read('lib/api.ts')
  assert.match(s, /'X-Parent-Token': parent/)
  assert.match(s, /PARENT_UNLOCK_REQUIRED/)
})

test('icon-only back buttons have an accessible name', () => {
  for (const p of [
    'app/[locale]/dashboard/playlists/new/page.tsx',
    'app/[locale]/dashboard/playlists/[id]/edit/page.tsx',
    'app/[locale]/dashboard/profiles/new/page.tsx',
    'app/[locale]/dashboard/profiles/[id]/page.tsx',
    'app/[locale]/dashboard/videos/new/page.tsx',
  ]) {
    assert.match(read(p), /aria-label="Retour" onClick=\{\(\) => router\.back\(\)\}/, p)
  }
})

test('dashboard header can shrink on small screens (no horizontal page overflow)', () => {
  const s = read('app/[locale]/dashboard/layout.tsx')
  assert.match(s, /min-w-0 items-center gap-1 overflow-x-auto/)
  assert.match(s, /min-w-0 max-w-full items-center gap-4/)
})

test('edit playlist page disables a full target profile, warns, and guards the save', () => {
  const s = read('app/[locale]/dashboard/playlists/[id]/edit/page.tsx')
  assert.match(s, /setOriginalProfileId\(pl\.profileId \?\? ''\)/)
  assert.match(s, /disabled=\{isMoveBlockedByLimit\(limits, p\.id, originalProfileId\)\}/)
  assert.match(s, /if \(isMoveBlockedByLimit\(limits, profileId, originalProfileId\)\)/)
  assert.match(s, /Limite atteinte : \{limits\?\.playlists\.max\} playlists maximum par profil/)
  const h = read('hooks/useAccountLimits.ts')
  assert.match(h, /if \(!targetProfileId \|\| targetProfileId === currentProfileId\) return false/)
})

test('child blocking screen shows the exact server reason; email change explains the sign-out', () => {
  const layout = read('app/[locale]/child/layout.tsx')
  assert.match(layout, /setDenialKind\(profile\.viewingDenial \?\? null\)/)
  assert.match(layout, /VIEWING_DENIAL_COPY\[denialKind \?\? 'BLOCKED'\]\.message/)
  const account = read('app/[locale]/dashboard/account/page.tsx')
  assert.match(account, /Un e-mail de validation a été envoyé à \$\{nextEmail\}/)
  assert.match(account, /auth\/login\?emailChanged=1/)
  const login = read('app/[locale]/auth/login/page.tsx')
  assert.match(login, /searchParams\.get\('emailChanged'\) === '1'/)
})

test('"Qui regarde ?" shows no profile picture on the web child screen', () => {
  const s = read('app/[locale]/child/page.tsx')
  assert.doesNotMatch(s, /ProfileAvatar/)
  assert.doesNotMatch(s, /avatarKey/)
  assert.match(s, /Qui regarde \?/)
})
