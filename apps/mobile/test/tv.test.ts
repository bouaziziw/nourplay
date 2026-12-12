import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  computeTvGridCardWidth,
  computeTvLayoutMetrics,
  TV_OVERSCAN,
  TV_THEME,
} from '../src/utils/tvLayout.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const TV_RESOLUTIONS = [
  { name: 'HD 720p (960x540 dp)', width: 960, height: 540, expectedTier: 'HD', expectedCols: 3 },
  { name: 'HD 720p (1280x720)', width: 1280, height: 720, expectedTier: 'HD', expectedCols: 4 },
  { name: 'Full HD 1080p (1920x1080)', width: 1920, height: 1080, expectedTier: 'FHD', expectedCols: 4 },
  { name: '4K UHD 2160p (3840x2160)', width: 3840, height: 2160, expectedTier: '4K', expectedCols: 4 },
] as const

for (const res of TV_RESOLUTIONS) {
  test(`computeTvLayoutMetrics scales cleanly for ${res.name}`, () => {
    const m = computeTvLayoutMetrics(res.width, res.height)
    assert.equal(m.tier, res.expectedTier)
    assert.equal(m.gridColumns, res.expectedCols)
    assert.ok(m.overscanX >= Math.round(res.width * 0.04), 'Horizontal overscan must be at least 4%')
    assert.ok(m.overscanY >= Math.round(res.height * 0.04), 'Vertical overscan must be at least 4%')
    assert.ok(m.heroHeight >= 310 && m.heroHeight <= 740, 'Hero height stays within cinema bounds')
    assert.ok(m.heroTitleSize >= 32, 'Hero title must remain legible at 10-foot viewing distance')
    assert.ok(m.sidebarWidth >= 160, 'Persistent sidebar must fit icon + label without truncation')
    assert.ok(m.sidebarExpandedWidth > m.sidebarCollapsedWidth, 'Expanded sidebar must be wider than collapsed rail')

    const cardWithSidebar = computeTvGridCardWidth(m, { withSidebar: true })
    const cardFull = computeTvGridCardWidth(m, { withSidebar: false })
    assert.ok(cardWithSidebar >= 220, `Grid card width with sidebar must be >= 220dp (got ${cardWithSidebar})`)
    assert.ok(cardFull > cardWithSidebar, 'Detail screen without sidebar should allocate wider cards')
  })
}

test('TV layout scales monotonically from HD to Full HD to 4K', () => {
  const hd = computeTvLayoutMetrics(960, 540)
  const fhd = computeTvLayoutMetrics(1920, 1080)
  const uhd = computeTvLayoutMetrics(3840, 2160)

  assert.ok(fhd.cardWidth > hd.cardWidth)
  assert.ok(uhd.cardWidth >= fhd.cardWidth)
  assert.ok(fhd.heroTitleSize > hd.heroTitleSize)
  assert.ok(uhd.heroTitleSize >= fhd.heroTitleSize)
  assert.equal(TV_OVERSCAN.horizontal, 48)
  assert.equal(TV_OVERSCAN.vertical, 28)
})

test('TV_THEME defines dark cinema palette and high-contrast focus tokens', () => {
  assert.equal(TV_THEME.bg, '#090D16')
  assert.equal(TV_THEME.focusBorder, '#FFFFFF')
  assert.equal(TV_THEME.textPrimary, '#F8FAFC')
})

test('TV streaming components expose Netflix-style Hero, Info Modal, persistent Sidebar, row focus memory, and Pressable focus', () => {
  const heroSrc = fs.readFileSync(path.join(__dirname, '../src/components/tv/TvHeroBanner.tsx'), 'utf8')
  const homeSrc = fs.readFileSync(path.join(__dirname, '../src/components/tv/TvHomeView.tsx'), 'utf8')
  const rowSrc = fs.readFileSync(path.join(__dirname, '../src/components/tv/TvContentRow.tsx'), 'utf8')
  const sidebarSrc = fs.readFileSync(path.join(__dirname, '../src/components/tv/TvSidebar.tsx'), 'utf8')
  const infoSrc = fs.readFileSync(path.join(__dirname, '../src/components/tv/TvInfoModal.tsx'), 'utf8')
  const playlistsSrc = fs.readFileSync(path.join(__dirname, '../src/screens/child/PlaylistsScreen.tsx'), 'utf8')
  const detailSrc = fs.readFileSync(path.join(__dirname, '../src/screens/child/PlaylistDetailScreen.tsx'), 'utf8')
  const watchSrc = fs.readFileSync(path.join(__dirname, '../src/screens/child/WatchScreen.tsx'), 'utf8')
  const focusableSrc = fs.readFileSync(path.join(__dirname, '../src/components/TvFocusable.tsx'), 'utf8')
  const playerSrc = fs.readFileSync(path.join(__dirname, '../src/components/VideoPlayer.tsx'), 'utf8')
  const profileSelectorSrc = fs.readFileSync(path.join(__dirname, '../src/screens/child/ProfileSelectorScreen.tsx'), 'utf8')
  const parentEditSrc = fs.readFileSync(path.join(__dirname, '../src/screens/parent/ParentPlaylistEditScreen.tsx'), 'utf8')
  const videoLibSrc = fs.readFileSync(path.join(__dirname, '../src/screens/parent/VideoLibraryScreen.tsx'), 'utf8')
  const appSrc = fs.readFileSync(path.join(__dirname, '../App.tsx'), 'utf8')

  assert.match(heroSrc, />Lire</)
  assert.match(heroSrc, /Plus d&apos;infos/)
  assert.match(homeSrc, /Reprendre la lecture/)
  assert.match(homeSrc, /Nouveautés & Vidéos/)
  assert.match(homeSrc, /Playlists pour Enfants/)
  assert.match(homeSrc, /Mes Favoris/)
  assert.match(homeSrc, /BackHandler\.addEventListener\('hardwareBackPress'/)
  assert.match(homeSrc, /focusActiveTab/)
  assert.match(homeSrc, /<FlatList/)
  assert.match(homeSrc, /computeTvGridCardWidth/)
  assert.doesNotMatch(homeSrc, /FALLBACK_CARDS/)
  assert.match(rowSrc, /lastFocusedIndexRef/)
  assert.match(rowSrc, /nextFocusLeft=/)
  assert.match(rowSrc, /removeClippedSubviews={false}/)
  assert.match(sidebarSrc, /Accueil/)
  assert.match(sidebarSrc, /Favoris/)
  assert.match(sidebarSrc, /Historique/)
  assert.match(sidebarSrc, /Profils/)
  assert.match(sidebarSrc, /nextFocusRight=/)
  assert.doesNotMatch(sidebarSrc, /position:\s*'absolute'/)
  assert.match(infoSrc, /onRequestClose={onClose}/)
  assert.match(playlistsSrc, /<TvHomeView/)

  // Child mode strictness: never query global video catalog, never fallback to allowAllApproved
  assert.doesNotMatch(playlistsSrc, /api\.videos\.search/)
  assert.doesNotMatch(playlistsSrc, /MOCK_FALLBACK_CARDS/)
  assert.doesNotMatch(playlistsSrc, /allowAllApproved/)
  assert.match(detailSrc, /profileId/)
  assert.match(detailSrc, /APPROVED/)
  assert.match(detailSrc, /computeTvGridCardWidth/)
  assert.match(detailSrc, /removeClippedSubviews={false}/)
  assert.match(watchSrc, /profileId/)
  assert.match(watchSrc, /APPROVED/)
  assert.match(watchSrc, /useState<boolean>\(\(\) => isTV \|\| phoneFullscreenPreference\)/)
  assert.match(watchSrc, /BackHandler\.addEventListener\('hardwareBackPress'/)
  assert.doesNotMatch(profileSelectorSrc, /tvHeaderLogoutBtn/)

  // TvFocusable uses Pressable (not TouchableOpacity which strips onFocus/onBlur in RN 0.88)
  assert.match(focusableSrc, /<Pressable/)
  assert.doesNotMatch(focusableSrc, /<TouchableOpacity/)
  assert.match(focusableSrc, /splitLayoutAndVisualStyle/)
  assert.match(playerSrc, /PlayerErrorBoundary/)
  assert.match(playerSrc, /surfaceType=\{isTV \? 'surfaceView' : 'textureView'\}/)
  assert.match(playerSrc, /contentFit="contain"/)
  assert.match(playerSrc, /scalesPageToFit=\{false\}/)
  assert.match(playerSrc, /object-fit.*contain/)
  assert.match(playerSrc, /TvFullscreenRemoteOverlay/)
  assert.match(parentEditSrc, /OptimizedImage/)
  assert.doesNotMatch(parentEditSrc, /Image\.prefetch/)
  assert.match(videoLibSrc, /validateSubmitUrl/)
  assert.match(videoLibSrc, /deferModalOpen/)
  assert.match(appSrc, /RootErrorBoundary/)
})
