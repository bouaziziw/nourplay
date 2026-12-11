import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/screens/child/PlaylistsScreen.tsx', import.meta.url), 'utf8')

describe('TV home loading', () => {
  it('uses the single aggregated child-home request, not one request per playlist', () => {
    assert.match(src, /api\.playlists\.childHome\(/)
    assert.doesNotMatch(src, /api\.playlists\s*\n?\s*\.getVideos\(/)
    assert.doesNotMatch(src, /i \+= 5/)
  })

  it('never falls back to the unfiltered parent playlist list on TV without a child profile', () => {
    const tvBlock = src.slice(src.indexOf('if (!profileId) {'))
    assert.match(tvBlock, /navigation\.replace\('ProfileSelector'\)/)
  })
})
