import test from 'node:test'
import assert from 'node:assert/strict'
import {
  extractTokenFromInput,
  getAuthErrorMessage,
  getPasswordStrength,
  isStrongPassword,
  isValidEmail,
} from '../src/utils/authError.ts'

class MockApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

test('isValidEmail validates standard email addresses', () => {
  assert.equal(isValidEmail('parent@nourplay.app'), true)
  assert.equal(isValidEmail('  parent+kid@example.fr  '), true)
  assert.equal(isValidEmail('invalid-email'), false)
  assert.equal(isValidEmail('a@b'), false)
})

test('isStrongPassword enforces length >= 12, uppercase, digit, special char', () => {
  assert.equal(isStrongPassword('Short1!'), false)
  assert.equal(isStrongPassword('alllowercase1!'), false)
  assert.equal(isStrongPassword('NoDigitsHere!!'), false)
  assert.equal(isStrongPassword('NoSpecialChar123'), false)
  assert.equal(isStrongPassword('ValidPassword1!'), true)
  assert.equal(getPasswordStrength('ValidPassword1!'), 4)
})

test('extractTokenFromInput handles full magic/reset URLs and raw tokens', () => {
  const tok = 'a'.repeat(64)
  assert.equal(
    extractTokenFromInput(`https://nour-play.app/fr/auth/magic-link/verify?token=${tok}`),
    tok,
  )
  assert.equal(
    extractTokenFromInput(`nourplay://magic-link?token=${tok}&foo=bar`),
    tok,
  )
  assert.equal(extractTokenFromInput(`  ${tok}  `), tok)
  assert.equal(extractTokenFromInput('   '), '')
})

test('getAuthErrorMessage formats ApiError, AbortError, TypeError, and fallback', () => {
  assert.equal(getAuthErrorMessage(new MockApiError(401, 'Identifiants invalides')), 'Identifiants invalides')
  const abort = new Error('aborted')
  abort.name = 'AbortError'
  assert.match(getAuthErrorMessage(abort), /trop de temps/)
  assert.match(getAuthErrorMessage(new TypeError('Failed to fetch')), /connexion internet/)
  assert.equal(getAuthErrorMessage(new Error('other'), 'Erreur fallback'), 'Erreur fallback')
})
