import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { childGuardAction } from '../src/lib/childGuard.ts'
import { isCredentialCheckPath } from '../src/lib/refreshStatus.ts'

// A signed-in account on a device: token restored, parent area locked, child area open.
const account = { authLoading: false, isUnlocking: false, parentModeUnlocked: false, hasToken: true, sessionUnavailable: false, sessionHydrated: true }

/** Simulates the child area: each step is a route the user lands on, optionally with a child profile selected. */
function visit(route, hasChildSession, overrides = {}) {
  return childGuardAction({ ...account, hasChildSession, isProfileSelector: route === 'profiles', ...overrides })
}

test('login → Accueil → Playlists → back to profiles → pick a profile: never asks to log in again', () => {
  const steps = [
    ['profiles', false], // right after login: pick a child
    ['home', true],      // Accueil
    ['playlists', true], // Playlists
    ['profiles', true],  // "Profils Enfants"
    ['profiles', true],  // click a profile (selection happens on this page)
    ['playlists', true], // the new child session
  ]
  for (const [route, hasChildSession] of steps) {
    assert.notEqual(visit(route, hasChildSession), 'login', `${route} must not redirect to login`)
    assert.equal(visit(route, hasChildSession), 'stay', `${route} stays`)
  }
})

test('picking a profile needs the account only, never a password: no profile → profile list, not login', () => {
  assert.equal(visit('playlists', false), 'profiles')
  assert.equal(visit('profiles', false), 'stay')
})

test('an unreachable API keeps the account signed in instead of redirecting to the login', () => {
  assert.equal(visit('profiles', true, { hasToken: false, sessionUnavailable: true }), 'wait')
  assert.equal(visit('playlists', true, { hasToken: false, sessionUnavailable: true }), 'wait')
})

test('only a definitive loss of the account goes to the login', () => {
  assert.equal(visit('profiles', true, { hasToken: false }), 'login')
  assert.equal(visit('profiles', true, { authLoading: true, hasToken: false }), 'wait')
})

test('silent refresh in progress or parent unlock in progress never redirects', () => {
  assert.equal(visit('home', true, { authLoading: true }), 'wait')
  assert.equal(visit('home', true, { isUnlocking: true }), 'wait')
  assert.equal(visit('home', false, { sessionHydrated: false }), 'wait')
})

test('a wrong child PIN or parent secret is a typo, not an expired session', () => {
  assert.equal(isCredentialCheckPath('/users/me/profiles/6f1c2b9e-0a53-4a0e-9f7a-0d1d9b6f3a11/pin/verify'), true)
  assert.equal(isCredentialCheckPath('/auth/verify-parent-password'), true)
  assert.equal(isCredentialCheckPath('/users/me/profiles'), false)
  assert.equal(isCredentialCheckPath('/playlists?page=1'), false)
})

test('the 401 retry in api.ts skips credential-check endpoints (no refresh rotation on a mistyped PIN)', () => {
  const src = readFileSync(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
  assert.equal((src.match(/!isCredentialCheckPath\(path\)/g) ?? []).length, 2)
})

test('the child layout decides through the shared guard and never redirects to login on its own', () => {
  const src = readFileSync(new URL('../src/app/[locale]/child/layout.tsx', import.meta.url), 'utf8')
  assert.match(src, /childGuardAction\(/)
  assert.equal((src.match(/router\.replace\(`\/\$\{locale\}\/auth\/login`\)/g) ?? []).length, 1)
  // Switching account from the blocking screen goes through the parent unlock, not a bare link to /auth/login.
  assert.doesNotMatch(src, /href=\{`\/\$\{locale\}\/auth\/login`\}/)
})

test('switching child profile resets the guard state of the previous profile (limit, pause reason, parent window)', () => {
  const src = readFileSync(new URL('../src/app/[locale]/child/layout.tsx', import.meta.url), 'utf8')
  const effect = src.slice(src.indexOf('const activeProfileId'))
  const body = effect.slice(0, effect.indexOf('}, [activeProfileId])'))
  for (const reset of ['setDailyWatchedSec(null)', 'setDenialKind(null)', 'setUnlockOpen(false)']) {
    assert.ok(body.includes(reset), `${reset} on profile change`)
  }
})
