import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSafeEmbedUrl,
  detectContentType,
  formatNativePlayerError,
  formatQualityLabel,
  pickQualityOptions,
  validateVideoPlaybackUrl,
} from '../src/utils/videoPlayback.ts'

test('validateVideoPlaybackUrl guards missing, malformed, and unsupported video URLs without crashing', () => {
  assert.equal(validateVideoPlaybackUrl(undefined).valid, false)
  assert.equal(validateVideoPlaybackUrl(null).valid, false)
  assert.equal(validateVideoPlaybackUrl('').valid, false)
  assert.equal(validateVideoPlaybackUrl('not-a-url').valid, false)
  assert.equal(validateVideoPlaybackUrl('ftp://example.com/video.mp4').valid, false)

  const avi = validateVideoPlaybackUrl('https://cdn.example.com/movie.avi')
  assert.equal(avi.valid, false)
  assert.match(avi.errorMessage ?? '', /AVI/)

  const flv = validateVideoPlaybackUrl('https://cdn.example.com/clip.flv')
  assert.equal(flv.valid, false)
  assert.match(flv.errorMessage ?? '', /FLV/)
})

test('validateVideoPlaybackUrl identifies direct Media3 streams and embed providers', () => {
  const mp4 = validateVideoPlaybackUrl('https://cdn.example.com/kids/episode1.mp4')
  assert.equal(mp4.valid, true)
  assert.equal(mp4.isDirect, true)

  const hls = validateVideoPlaybackUrl('https://cdn.example.com/stream/index.m3u8')
  assert.equal(hls.valid, true)
  assert.equal(hls.isDirect, true)
  assert.equal(detectContentType(hls.url), 'hls')

  const dash = validateVideoPlaybackUrl('https://cdn.example.com/stream/manifest.mpd')
  assert.equal(dash.valid, true)
  assert.equal(dash.isDirect, true)
  assert.equal(detectContentType(dash.url), 'dash')

  const yt = validateVideoPlaybackUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  assert.equal(yt.valid, true)
  assert.equal(yt.isDirect, false)
})

test('buildSafeEmbedUrl normalizes YouTube, Vimeo, and Dailymotion URLs safely', () => {
  assert.equal(buildSafeEmbedUrl(''), '')
  const ytWatch = buildSafeEmbedUrl('https://www.youtube.com/watch?v=abc123XYZ00')
  assert.match(ytWatch, /^https:\/\/www\.youtube\.com\/embed\/abc123XYZ00\?/)

  const ytShorts = buildSafeEmbedUrl('https://www.youtube.com/shorts/shortId1234')
  assert.match(ytShorts, /^https:\/\/www\.youtube\.com\/embed\/shortId1234\?/)

  const ytLive = buildSafeEmbedUrl('https://www.youtube.com/live/liveId56789')
  assert.match(ytLive, /^https:\/\/www\.youtube\.com\/embed\/liveId56789\?/)

  const vimeo = buildSafeEmbedUrl('https://vimeo.com/987654321')
  assert.match(vimeo, /^https:\/\/player\.vimeo\.com\/video\/987654321\?/)

  const dm = buildSafeEmbedUrl('https://www.dailymotion.com/video/x8abcde')
  assert.match(dm, /^https:\/\/www\.dailymotion\.com\/embed\/video\/x8abcde\?/)
})

test('formatNativePlayerError maps codec, network, and OOM errors to clear French messages', () => {
  assert.match(formatNativePlayerError('MediaCodecVideoRenderer error: decoder failed'), /codec/i)
  assert.match(formatNativePlayerError('HTTP 504 gateway timeout'), /réseau/i)
  assert.match(formatNativePlayerError('EGL_BAD_ALLOC out of memory'), /mémoire/i)
})

test('formatQualityLabel and pickQualityOptions deduplicate, filter unsupported, and sort descending', () => {
  assert.equal(formatQualityLabel(null), 'Auto')
  assert.equal(formatQualityLabel(2160), '4K')
  assert.equal(formatQualityLabel(1080), '1080p')
  assert.equal(formatQualityLabel(720), '720p')

  const options = pickQualityOptions([
    { size: { width: 1280, height: 720 }, isSupported: true },
    { size: { width: 3840, height: 2160 }, isSupported: true },
    { size: { width: 1920, height: 1080 }, isSupported: true },
    { size: { width: 1920, height: 1080 }, isSupported: true },
    { size: { width: 7680, height: 4320 }, isSupported: false },
  ])
  assert.deepEqual(
    options.map((o) => o.label),
    ['4K', '1080p', '720p'],
  )
})

import { classifyEmbedError, isAllowedEmbedNavigationUrl } from '../src/utils/videoPlayback.ts'

test('classifyEmbedError maps YouTube 101/150 and DOM reason to a permanent embed-disabled state', () => {
  for (const input of [101, 150, '150', "Le propriétaire de la vidéo a désactivé la lecture sur d'autres sites Web"]) {
    const r = classifyEmbedError(input)
    assert.equal(r.kind, 'embed-disabled')
    assert.equal(r.permanent, true)
  }
})

test('classifyEmbedError handles removed, invalid and unknown errors', () => {
  assert.equal(classifyEmbedError(100).kind, 'removed')
  assert.equal(classifyEmbedError('Cette vidéo est privée').kind, 'removed')
  assert.equal(classifyEmbedError(2).kind, 'invalid')
  const unknown = classifyEmbedError(5)
  assert.equal(unknown.kind, 'unknown')
  assert.equal(unknown.permanent, false)
  assert.equal(classifyEmbedError(undefined).permanent, false)
})

test('isAllowedEmbedNavigationUrl keeps the child inside the embed player', () => {
  assert.equal(isAllowedEmbedNavigationUrl('https://www.youtube.com/embed/abc?rel=0'), true)
  assert.equal(isAllowedEmbedNavigationUrl('https://www.youtube.com/watch?v=abc'), false)
  assert.equal(isAllowedEmbedNavigationUrl('https://www.youtube.com/@channel'), false)
  assert.equal(isAllowedEmbedNavigationUrl('https://youtu.be/abc'), false)
  assert.equal(isAllowedEmbedNavigationUrl('https://evil.example.com/'), false)
  assert.equal(isAllowedEmbedNavigationUrl('intent://youtube.com'), false)
  assert.equal(isAllowedEmbedNavigationUrl('https://player.vimeo.com/video/1'), true)
  assert.equal(isAllowedEmbedNavigationUrl('https://anything.example.com/x.js', false), true)
})

test('buildSafeEmbedUrl locks the YouTube player (no related, branding, annotations, keyboard)', () => {
  const url = buildSafeEmbedUrl('https://www.youtube.com/watch?v=abcdefghijk')
  for (const p of ['rel=0', 'modestbranding=1', 'iv_load_policy=3', 'disablekb=1', 'fs=0']) {
    assert.ok(url.includes(p), p)
  }
})
