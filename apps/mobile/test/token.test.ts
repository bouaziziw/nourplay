import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isJwtExpiringSoon, normalizeApiErrorMessage, shouldAttemptTokenRefresh } from '../src/utils/token.ts'

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${header}.${body}.sig`
}

describe('isJwtExpiringSoon', () => {
  it('returns true when token is expired or within buffer', () => {
    const now = 1_700_000_000_000
    const expired = makeJwt({ exp: 1_699_999_900 })
    const expiringSoon = makeJwt({ exp: 1_700_000_060 })
    const fresh = makeJwt({ exp: 1_700_000_600 })

    assert.equal(isJwtExpiringSoon(expired, 120, now), true)
    assert.equal(isJwtExpiringSoon(expiringSoon, 120, now), true)
    assert.equal(isJwtExpiringSoon(fresh, 120, now), false)
  })
})

describe('shouldAttemptTokenRefresh', () => {
  it('refreshes on 401 with Bearer token on protected routes', () => {
    assert.equal(shouldAttemptTokenRefresh(401, '/users/me', true, 'Token invalide ou expiré'), true)
    assert.equal(shouldAttemptTokenRefresh(401, '/playlists', true, 'Token invalide ou expiré'), true)
  })

  it('does not refresh on wrong password/PIN or public auth endpoints', () => {
    assert.equal(shouldAttemptTokenRefresh(401, '/auth/verify-parent-password', true, 'Mot de passe ou code PIN incorrect'), false)
    assert.equal(shouldAttemptTokenRefresh(401, '/users/profiles/1/verify-pin', true, 'Code PIN incorrect'), false)
    assert.equal(shouldAttemptTokenRefresh(401, '/auth/login', false, 'Email ou mot de passe incorrect'), false)
    assert.equal(shouldAttemptTokenRefresh(403, '/playlists', true, 'Forbidden'), false)
  })

  it('does not treat a mistyped child PIN as an expired session (real API path and message)', () => {
    const pinPath = '/users/me/profiles/6f1c2b9e-0a53-4a0e-9f7a-0d1d9b6f3a11/pin/verify'
    assert.equal(shouldAttemptTokenRefresh(401, pinPath, true, 'PIN incorrect'), false)
    // Whatever the message, the credential-check endpoint never rotates the refresh token.
    assert.equal(shouldAttemptTokenRefresh(401, pinPath, true, 'anything'), false)
    // A genuinely expired token on a normal route still refreshes silently.
    assert.equal(shouldAttemptTokenRefresh(401, '/users/me/profiles', true, 'Token invalide ou expiré'), true)
  })
})

describe('normalizeApiErrorMessage', () => {
  it('maps raw throttler 429 text to friendly French message', () => {
    assert.equal(
      normalizeApiErrorMessage(429, 'ThrottlerException: Too Many Requests', 'Too Many Requests'),
      'Trop de tentatives. Veuillez patienter une minute avant de réessayer.',
    )
    assert.equal(
      normalizeApiErrorMessage(429, 'Compte temporairement verrouillé pendant 15 minutes.'),
      'Compte temporairement verrouillé pendant 15 minutes.',
    )
  })
})

import { classifyRefreshStatus } from '../src/utils/token.ts'

it('classifyRefreshStatus only invalidates on definitive rejections', () => {
  for (const s of [204, 400, 401, 403]) assert.equal(classifyRefreshStatus(s), 'invalid')
  for (const s of [408, 429, 500, 502, 503]) assert.equal(classifyRefreshStatus(s), 'transient')
  assert.equal(classifyRefreshStatus(200), 'ok')
})
