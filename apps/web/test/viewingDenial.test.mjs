import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { classifyViewingDenial, VIEWING_DENIAL_COPY } from '../src/lib/viewingDenial.ts'

test('classifies the server viewing-policy 403 messages', () => {
  assert.equal(classifyViewingDenial(403, 'Limite de temps quotidienne atteinte'), 'DAILY_LIMIT')
  assert.equal(classifyViewingDenial(403, 'Visionnage non autorisé en dehors des plages horaires configurées'), 'OUTSIDE_SCHEDULE')
  assert.equal(classifyViewingDenial(403, 'Mode coucher actif : le visionnage est suspendu pendant l’heure du coucher'), 'BEDTIME')
  assert.equal(classifyViewingDenial(403, 'Le visionnage a été mis en pause par un parent.'), 'BLOCKED')
})

test('prefers the structured code and reason over the message', () => {
  assert.equal(classifyViewingDenial(403, 'texte reformulé', { code: 'VIEWING_DENIED', reason: 'BEDTIME' }), 'BEDTIME')
  assert.equal(classifyViewingDenial(403, 'Limite de temps quotidienne atteinte', { code: 'VIEWING_DENIED', reason: 'UNKNOWN' }), null)
  assert.equal(classifyViewingDenial(403, 'x', { code: 'OTHER', reason: 'BEDTIME' }), null)
})

test('ignores other errors so generic handling is kept', () => {
  assert.equal(classifyViewingDenial(500, 'Limite de temps quotidienne atteinte'), null)
  assert.equal(classifyViewingDenial(403, 'Accès refusé'), null)
  assert.equal(classifyViewingDenial(undefined, undefined), null)
})

test('every denial has child-facing copy', () => {
  for (const k of ['DAILY_LIMIT', 'OUTSIDE_SCHEDULE', 'BEDTIME', 'BLOCKED']) {
    assert.ok(VIEWING_DENIAL_COPY[k].title && VIEWING_DENIAL_COPY[k].message)
  }
})

test('household timezone is synced only right after the parent authenticated, with the secret', () => {
  const auth = readFileSync(new URL('../src/hooks/useAuth.tsx', import.meta.url), 'utf8')
  assert.match(auth, /syncHouseholdTimezone\(result\.accessToken, password\)/)
  assert.match(auth, /syncHouseholdTimezone\(currentToken, passwordOrPin\)/)
  for (const p of ['../src/app/[locale]/child/layout.tsx', '../src/app/[locale]/child/page.tsx']) {
    assert.doesNotMatch(readFileSync(new URL(p, import.meta.url), 'utf8'), /syncHouseholdTimezone|updateTimezone/, p)
  }
})
