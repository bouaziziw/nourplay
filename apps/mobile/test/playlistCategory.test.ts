import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  AGE_GROUPS,
  formatScheduleInputValue,
  getCategoryBadge,
  getLanguageBadge,
  isValidExternalPlaylistUrl,
  LANGUAGE_OPTIONS,
  packPlaylistDescription,
  parseScheduleInputToIso,
  PLAYLIST_CATEGORIES,
  unpackPlaylistDescription,
  VISIBILITY_OPTIONS,
} from '../src/utils/playlistCategory.ts'
import { getPlaylistTheme } from '../src/utils/channelTheme.ts'

test('packPlaylistDescription and unpackPlaylistDescription round-trip cleanly', () => {
  const packed = packPlaylistDescription('stories', 'Contes éducatifs du soir')
  assert.equal(packed, '[cat:stories] Contes éducatifs du soir')

  const unpacked = unpackPlaylistDescription(packed, 'Ma playlist')
  assert.equal(unpacked.category, 'stories')
  assert.equal(unpacked.cleanDescription, 'Contes éducatifs du soir')

  const emptyDescPacked = packPlaylistDescription('animals', '   ')
  assert.equal(emptyDescPacked, '[cat:animals]')
  assert.deepEqual(unpackPlaylistDescription(emptyDescPacked, 'Autre'), {
    category: 'animals',
    cleanDescription: '',
  })
})

test('unpackPlaylistDescription falls back to semantic detection when no [cat:...] tag exists', () => {
  const res = unpackPlaylistDescription('Vidéos de lions et safaris', 'Découverte nature')
  assert.equal(res.category, 'animals')
  assert.equal(res.cleanDescription, 'Vidéos de lions et safaris')
})

test('getPlaylistTheme resolves explicit [cat:...] tags identically to web', () => {
  assert.equal(getPlaylistTheme('Test', '[cat:stories]').category, 'stories')
  assert.equal(getPlaylistTheme('Test', '[cat:animals]').category, 'animals')
  assert.equal(getPlaylistTheme('Test', '[cat:fun]').category, 'fun')
  assert.equal(getPlaylistTheme('Test', '[cat:creativity]').emoji, '🎨')
  assert.equal(getPlaylistTheme('Test', '[cat:learn]').category, 'learn')
  assert.equal(getPlaylistTheme('Test', '[cat:cartoons]').emoji, '🚀')
  assert.equal(getPlaylistTheme('Test', '[cat:general]').category, 'general')
})

test('isValidExternalPlaylistUrl validates http/https URLs and rejects invalid ones', () => {
  assert.equal(isValidExternalPlaylistUrl('https://www.youtube.com/playlist?list=PL123'), true)
  assert.equal(isValidExternalPlaylistUrl('https://www.youtube.com/@chaine'), true)
  assert.equal(isValidExternalPlaylistUrl('https://vimeo.com/channels/staffpicks'), true)
  assert.equal(isValidExternalPlaylistUrl('https://www.dailymotion.com/franceinfo'), true)
  assert.equal(isValidExternalPlaylistUrl('http://example.com/list'), true)

  assert.equal(isValidExternalPlaylistUrl(''), false)
  assert.equal(isValidExternalPlaylistUrl('not-a-url'), false)
  assert.equal(isValidExternalPlaylistUrl('ftp://youtube.com/list'), false)
  assert.equal(isValidExternalPlaylistUrl('javascript:alert(1)'), false)
})

test('parseScheduleInputToIso and formatScheduleInputValue handle schedule timestamps', () => {
  const iso = parseScheduleInputToIso('2026-12-31 18:30')
  assert.ok(iso)
  assert.match(iso, /^2026-12-31T\d{2}:30:00\.000Z$/)
  assert.equal(parseScheduleInputToIso('invalid-date'), null)
  assert.equal(parseScheduleInputToIso('   '), null)

  const formatted = formatScheduleInputValue(iso)
  assert.match(formatted, /^\d{4}-\d{2}-\d{2} \d{2}:30$/)
  assert.equal(formatScheduleInputValue(null), '')
})

test('badges return expected emoji/flag and fallback gracefully', () => {
  assert.deepEqual(getCategoryBadge('stories'), { label: 'Histoires & Contes', emoji: '🌙' })
  assert.deepEqual(getCategoryBadge('unknown'), { label: 'Général', emoji: '🎬' })
  assert.deepEqual(getLanguageBadge('ar'), { label: 'Arabe (العربية)', flag: '🇸🇦' })
  assert.deepEqual(getLanguageBadge('pt'), { label: 'PT', flag: '🌐' })
})

test('mobile playlist options match web options', () => {
  assert.equal(PLAYLIST_CATEGORIES.length, 7)
  assert.equal(LANGUAGE_OPTIONS.length, 8)
  assert.equal(AGE_GROUPS.length, 5)
  assert.equal(VISIBILITY_OPTIONS.length, 3)

  const webCatSrc = readFileSync(resolve('apps/web/src/lib/playlistCategory.ts'), 'utf8')
  for (const cat of PLAYLIST_CATEGORIES) {
    assert.ok(webCatSrc.includes(`id: '${cat.id}'`), `Web missing category ${cat.id}`)
  }
  for (const lang of LANGUAGE_OPTIONS) {
    assert.ok(webCatSrc.includes(`value: '${lang.value}'`), `Web missing language ${lang.value}`)
  }

  const mobileEditSrc = readFileSync(
    resolve('apps/mobile/src/screens/parent/ParentPlaylistEditScreen.tsx'),
    'utf8',
  )
  assert.ok(mobileEditSrc.includes('importExternalPlaylist'))
  assert.ok(mobileEditSrc.includes('externalPlaylistUrl'))
})
