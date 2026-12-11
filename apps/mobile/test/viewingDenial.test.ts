import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { classifyViewingDenial } from '../src/utils/viewingDenial.ts'

describe('viewing denial classification', () => {
  it('maps the server 403 messages', () => {
    assert.equal(classifyViewingDenial(403, 'Limite de temps quotidienne atteinte'), 'DAILY_LIMIT')
    assert.equal(classifyViewingDenial(403, 'Visionnage non autorisé en dehors des plages horaires configurées'), 'OUTSIDE_SCHEDULE')
    assert.equal(classifyViewingDenial(403, 'Mode coucher actif : le visionnage est suspendu'), 'BEDTIME')
    assert.equal(classifyViewingDenial(403, 'Le visionnage a été mis en pause par un parent.'), 'BLOCKED')
    assert.equal(classifyViewingDenial(500, 'Limite de temps quotidienne atteinte'), null)
  })

  it('prefers the structured code and reason over the message', () => {
    assert.equal(classifyViewingDenial(403, 'texte reformulé', { code: 'VIEWING_DENIED', reason: 'BEDTIME' }), 'BEDTIME')
    assert.equal(classifyViewingDenial(403, 'Limite de temps quotidienne atteinte', { code: 'VIEWING_DENIED', reason: 'UNKNOWN' }), null)
  })

  it('treats a server denial as terminal: cached or fallback videos never reach the player', () => {
    const watch = readFileSync(new URL('../src/screens/child/WatchScreen.tsx', import.meta.url), 'utf8')
    // the denial screen no longer depends on the video being absent
    assert.match(watch, /if \(viewingDenial\) \{/)
    assert.doesNotMatch(watch, /viewingDenial && !video/)
    // and the video handed to the player is discarded once a denial is set
    assert.match(watch, /const video = isApprovedForChild && !viewingDenial \? candidateVideo : null/)
  })

  it('always authorizes with the server, even when a cached TV card carries an embed URL', () => {
    const watch = readFileSync(new URL('../src/screens/child/WatchScreen.tsx', import.meta.url), 'utf8')
    assert.doesNotMatch(watch, /!fallbackVideo\?\.embedUrl/)
    assert.match(watch, /api\.videos\.getById\(auth\.token, videoId, profileId\)/)
  })

  it('syncs the household timezone only right after parent authentication, with the secret', () => {
    const auth = readFileSync(new URL('../src/hooks/useAuth.ts', import.meta.url), 'utf8')
    assert.match(auth, /syncHouseholdTimezone\(result\.accessToken, password\)/)
    assert.match(auth, /syncHouseholdTimezone\(currentToken, password\)/)
  })
})
