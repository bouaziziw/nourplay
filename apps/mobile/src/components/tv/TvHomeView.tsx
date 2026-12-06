import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  BackHandler,
  Platform,
} from 'react-native'
import type {
  InProgressItem,
  PlaylistSummary,
  VideoFavorite,
  VideoSummary,
  WatchHistoryItem,
} from '../../api'
import { getPlaylistTheme } from '../../utils/channelTheme'
import { PLAYLIST_CATEGORIES, unpackPlaylistDescription } from '../../utils/playlistCategory'
import { TV_THEME, useTvLayoutMetrics } from '../../utils/tv'
import { computeTvGridCardWidth } from '../../utils/tvLayout'
import { TvFocusable } from '../TvFocusable'
import { OptimizedImage, prefetchImages } from '../OptimizedImage'
import { TvSidebar, type TvTabKey } from './TvSidebar'
import { TvHeroBanner } from './TvHeroBanner'
import { TvInfoModal } from './TvInfoModal'
import { TvContentRow, type TvRowItem } from './TvContentRow'

const CARD_PALETTE = ['#0369a1', '#3730a3', '#0e7490', '#9d174d']

export interface ChildApprovedVideo extends VideoSummary {
  playlistId?: string
  playlistName?: string
}

function formatDuration(sec?: number | null): string | undefined {
  if (!sec || sec <= 0) return undefined
  const m = Math.floor(sec / 60)
  return m > 0 ? `${m} min` : `${sec}s`
}

interface HomeRowSection {
  key: string
  title: string
  emoji: string
  items: TvRowItem[]
}

interface GridCardItem {
  id: string
  title: string
  subtitle?: string
  thumbnailUrl?: string | null
  badgeText?: string
  fallbackColor: string
  fallbackEmoji: string
  onPress: () => void
}

interface Props {
  playlists: PlaylistSummary[]
  inProgress: InProgressItem[]
  approvedVideos: ChildApprovedVideo[]
  favorites: VideoFavorite[]
  history: WatchHistoryItem[]
  loading: boolean
  loadError: string
  session: {
    profileId: string
    displayName: string
    dailyLimitMin: number | null
    sessionLimitMin: number | null
    activatedAt: number
  } | null
  onRetry: () => void
  onOpenPlaylist: (id: string, name: string) => void
  onPlayVideo: (videoId: string, playlistId?: string, fallbackVideo?: VideoSummary) => void
  onOpenProfiles: () => void
  onOpenParent: () => void
  onTimerExpire: () => void
}

export function TvHomeView({
  playlists,
  inProgress,
  approvedVideos,
  favorites,
  history,
  loading,
  loadError,
  session,
  onRetry,
  onOpenPlaylist,
  onPlayVideo,
  onOpenProfiles,
  onOpenParent,
  onTimerExpire,
}: Props) {
  const metrics = useTvLayoutMetrics()
  const homeListRef = useRef<FlatList<HomeRowSection> | null>(null)
  const gridListRef = useRef<FlatList<GridCardItem> | null>(null)

  const [activeTab, setActiveTab] = useState<TvTabKey>('home')
  const [infoVisible, setInfoVisible] = useState(false)
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [selectedLang, setSelectedLang] = useState<string>('all')

  // Handle remote Back: close info modal or return to Home tab
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (infoVisible) {
        setInfoVisible(false)
        return true
      }
      if (activeTab !== 'home') {
        setActiveTab('home')
        homeListRef.current?.scrollToOffset({ offset: 0, animated: true })
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [infoVisible, activeTab])

  // Prefetch a capped batch of visible thumbnails into memory-disk cache
  useEffect(() => {
    const uris: Array<string | null | undefined> = [
      ...playlists.slice(0, 6).map((p) => p.playlistVideos?.[0]?.video?.thumbnailUrl),
      ...inProgress.slice(0, 4).map((ip) => ip.video.thumbnailUrl),
      ...approvedVideos.slice(0, 6).map((v) => v.thumbnailUrl),
    ]
    prefetchImages(uris, 12)
  }, [playlists, inProgress, approvedVideos])

  const featuredPlaylist = useMemo(() => {
    if (playlists.length === 0) return null
    return playlists.find((p) => p.playlistVideos && p.playlistVideos.length > 0) || playlists[0]
  }, [playlists])

  const featuredFirstVideo = featuredPlaylist?.playlistVideos?.[0]?.video
  const featuredTheme = useMemo(
    () =>
      featuredPlaylist
        ? getPlaylistTheme(featuredPlaylist.name, featuredPlaylist.description)
        : getPlaylistTheme('NourPlay'),
    [featuredPlaylist],
  )

  const featuredTitle = featuredPlaylist ? featuredPlaylist.name : 'Aucune playlist disponible'

  const featuredDesc = useMemo(() => {
    if (!featuredPlaylist) {
      return 'Demande à un parent d’ajouter et de valider des vidéos pour ton espace.'
    }
    const clean = featuredPlaylist.description
      ? unpackPlaylistDescription(featuredPlaylist.description, featuredPlaylist.name).cleanDescription
      : ''
    return (
      clean ||
      'Contenu vérifié et validé par tes parents, sans publicité, sélectionné pour apprendre et rêver en famille.'
    )
  }, [featuredPlaylist])

  const featuredMeta = useMemo(() => {
    const items: string[] = []
    if (featuredPlaylist) {
      const count = featuredPlaylist._count?.playlistVideos ?? featuredPlaylist.playlistVideos?.length ?? 0
      items.push(`${count} vidéo${count !== 1 ? 's' : ''}`)
      if (featuredPlaylist.languages && featuredPlaylist.languages.length > 0) {
        items.push(featuredPlaylist.languages.join(' · ').toUpperCase())
      }
    }
    return items
  }, [featuredPlaylist])

  const handlePlayFeatured = useCallback(() => {
    if (featuredFirstVideo && featuredPlaylist) {
      onPlayVideo(featuredFirstVideo.id, featuredPlaylist.id)
    } else if (featuredPlaylist) {
      onOpenPlaylist(featuredPlaylist.id, featuredPlaylist.name)
    }
  }, [featuredFirstVideo, featuredPlaylist, onPlayVideo, onOpenPlaylist])

  // Lookup map strictly limited to parent-approved videos
  const videoMap = useMemo(() => {
    const map = new Map<string, ChildApprovedVideo>()
    for (const v of approvedVideos) map.set(v.id, v)
    for (const f of favorites) {
      if (!map.has(f.video.id)) map.set(f.video.id, f.video)
    }
    for (const ip of inProgress) {
      if (!map.has(ip.video.id)) {
        map.set(ip.video.id, {
          id: ip.video.id,
          title: ip.video.title,
          thumbnailUrl: ip.video.thumbnailUrl,
          durationSec: ip.video.durationSec,
          embedUrl: ip.video.embedUrl ?? '',
          language: null,
          ageRating: 'ALL',
        })
      }
    }
    for (const h of history) {
      if (!map.has(h.video.id)) {
        map.set(h.video.id, {
          id: h.video.id,
          title: h.video.title,
          thumbnailUrl: h.video.thumbnailUrl,
          durationSec: h.video.durationSec ?? null,
          embedUrl: h.video.embedUrl ?? '',
          language: null,
          ageRating: 'ALL',
        })
      }
    }
    return map
  }, [approvedVideos, inProgress, favorites, history])

  // Row 1: Reprendre la lecture
  const inProgressItems = useMemo<TvRowItem[]>(() => {
    return inProgress.map((item) => {
      const dur = item.video.durationSec ?? 0
      const pct = dur > 0 ? Math.round((item.positionSec / dur) * 100) : 35
      return {
        id: `resume:${item.video.id}`,
        title: item.video.title,
        subtitle: `Reprendre à ${Math.floor(item.positionSec / 60)}m`,
        thumbnailUrl: item.video.thumbnailUrl,
        badgeText: formatDuration(item.video.durationSec),
        progressPct: pct,
      }
    })
  }, [inProgress])

  // Row 2: Nouveautés & Vidéos (strictly from parent-approved playlists)
  const newVideoItems = useMemo<TvRowItem[]>(() => {
    return approvedVideos.slice(0, 16).map((v) => ({
      id: v.playlistId ? `plvideo:${v.playlistId}:${v.id}` : `video:${v.id}`,
      title: v.title,
      subtitle: v.playlistName || (v.language ? v.language.toUpperCase() : 'Vidéo validée'),
      thumbnailUrl: v.thumbnailUrl,
      badgeText: formatDuration(v.durationSec),
    }))
  }, [approvedVideos])

  // Row 3: All Playlists
  const toPlaylistRowItems = useCallback((list: PlaylistSummary[]): TvRowItem[] => {
    return list.map((pl, idx) => {
      const theme = getPlaylistTheme(pl.name, pl.description)
      const firstThumb = pl.playlistVideos?.[0]?.video?.thumbnailUrl
      const count = pl._count?.playlistVideos ?? pl.playlistVideos?.length ?? 0
      return {
        id: `playlist:${pl.id}`,
        title: pl.name,
        subtitle: theme.channelLabel,
        thumbnailUrl: firstThumb,
        badgeText: `${count} vidéo${count !== 1 ? 's' : ''}`,
        fallbackColor: CARD_PALETTE[idx % CARD_PALETTE.length],
        fallbackEmoji: theme.emoji,
      }
    })
  }, [])

  const allPlaylistItems = useMemo<TvRowItem[]>(() => {
    return toPlaylistRowItems(playlists)
  }, [playlists, toPlaylistRowItems])

  // Row 4: Favoris
  const favoriteItems = useMemo<TvRowItem[]>(() => {
    return favorites.map((fav) => ({
      id: `video:${fav.video.id}`,
      title: fav.video.title,
      subtitle: 'Favori',
      thumbnailUrl: fav.video.thumbnailUrl,
      badgeText: formatDuration(fav.video.durationSec),
    }))
  }, [favorites])

  // Category-specific playlist rows
  const categoryRows = useMemo(() => {
    return PLAYLIST_CATEGORIES.map((cat) => {
      const matching = playlists.filter((pl) => {
        const unpacked = unpackPlaylistDescription(pl.description, pl.name)
        return unpacked.category === cat.id
      })
      return {
        cat,
        items: toPlaylistRowItems(matching),
      }
    }).filter((entry) => entry.items.length > 0)
  }, [playlists, toPlaylistRowItems])

  const homeSections = useMemo<HomeRowSection[]>(() => {
    const sections: HomeRowSection[] = []
    if (inProgressItems.length > 0) {
      sections.push({ key: 'resume', title: 'Reprendre la lecture', emoji: '⏯️', items: inProgressItems })
    }
    if (newVideoItems.length > 0) {
      sections.push({ key: 'new', title: 'Nouveautés & Vidéos', emoji: '✨', items: newVideoItems })
    }
    if (allPlaylistItems.length > 0) {
      sections.push({ key: 'playlists', title: 'Playlists pour Enfants', emoji: '🎬', items: allPlaylistItems })
    }
    if (favoriteItems.length > 0) {
      sections.push({ key: 'favorites', title: 'Mes Favoris', emoji: '❤️', items: favoriteItems })
    }
    for (const { cat, items } of categoryRows) {
      sections.push({ key: `cat:${cat.id}`, title: cat.label, emoji: cat.emoji, items })
    }
    return sections
  }, [inProgressItems, newVideoItems, allPlaylistItems, favoriteItems, categoryRows])

  const handleRowItemPress = useCallback(
    (item: TvRowItem) => {
      if (item.id.startsWith('playlist:')) {
        const id = item.id.slice('playlist:'.length)
        onOpenPlaylist(id, item.title)
        return
      }
      if (item.id.startsWith('plvideo:')) {
        const [, plId, vidId] = item.id.split(':')
        onPlayVideo(vidId, plId, videoMap.get(vidId))
        return
      }
      if (item.id.startsWith('resume:') || item.id.startsWith('video:')) {
        const vidId = item.id.split(':')[1]
        const mapped = videoMap.get(vidId)
        onPlayVideo(vidId, mapped?.playlistId, mapped)
      }
    },
    [onOpenPlaylist, onPlayVideo, videoMap],
  )

  const handleSelectTab = useCallback((tab: TvTabKey) => {
    setActiveTab(tab)
    homeListRef.current?.scrollToOffset({ offset: 0, animated: false })
    gridListRef.current?.scrollToOffset({ offset: 0, animated: false })
  }, [])

  // Filtered grids for Playlists / Videos tabs
  const filteredPlaylists = useMemo(() => {
    if (selectedCategory === 'all') return playlists
    return playlists.filter((pl) => unpackPlaylistDescription(pl.description, pl.name).category === selectedCategory)
  }, [playlists, selectedCategory])

  const filteredVideos = useMemo(() => {
    if (selectedLang === 'all') return approvedVideos
    return approvedVideos.filter((v) => (v.language || '').toLowerCase() === selectedLang)
  }, [approvedVideos, selectedLang])

  const gridCardWidth = useMemo(
    () => computeTvGridCardWidth(metrics, { withSidebar: true }),
    [metrics],
  )

  const activeGridData = useMemo<GridCardItem[]>(() => {
    if (activeTab === 'playlists') {
      return filteredPlaylists.map((pl, idx) => {
        const theme = getPlaylistTheme(pl.name, pl.description)
        const thumb = pl.playlistVideos?.[0]?.video?.thumbnailUrl
        const count = pl._count?.playlistVideos ?? pl.playlistVideos?.length ?? 0
        return {
          id: pl.id,
          title: pl.name,
          subtitle: `${theme.emoji} ${theme.channelLabel}`,
          thumbnailUrl: thumb,
          badgeText: `${count} vidéo${count !== 1 ? 's' : ''}`,
          fallbackColor: CARD_PALETTE[idx % CARD_PALETTE.length],
          fallbackEmoji: theme.emoji,
          onPress: () => onOpenPlaylist(pl.id, pl.name),
        }
      })
    }

    if (activeTab === 'videos') {
      return filteredVideos.map((v, idx) => ({
        id: v.id,
        title: v.title,
        subtitle: v.playlistName,
        thumbnailUrl: v.thumbnailUrl,
        badgeText: formatDuration(v.durationSec),
        fallbackColor: CARD_PALETTE[idx % CARD_PALETTE.length],
        fallbackEmoji: '🎥',
        onPress: () => onPlayVideo(v.id, v.playlistId, v),
      }))
    }

    if (activeTab === 'favorites') {
      return favorites.map((fav, idx) => ({
        id: fav.id,
        title: fav.video.title,
        subtitle: 'Favori',
        thumbnailUrl: fav.video.thumbnailUrl,
        badgeText: formatDuration(fav.video.durationSec),
        fallbackColor: CARD_PALETTE[idx % CARD_PALETTE.length],
        fallbackEmoji: '❤️',
        onPress: () => onPlayVideo(fav.video.id, videoMap.get(fav.video.id)?.playlistId, fav.video),
      }))
    }

    return history.map((h, idx) => {
      const mapped = videoMap.get(h.video.id)
      return {
        id: h.id,
        title: h.video.title,
        thumbnailUrl: h.video.thumbnailUrl,
        badgeText: h.completed ? '✓ Terminé' : 'Revoir',
        fallbackColor: CARD_PALETTE[idx % CARD_PALETTE.length],
        fallbackEmoji: '📺',
        onPress: () => onPlayVideo(h.video.id, mapped?.playlistId, mapped),
      }
    })
  }, [activeTab, filteredPlaylists, filteredVideos, favorites, history, onOpenPlaylist, onPlayVideo, videoMap])

  const renderGridCard = useCallback(
    ({ item, index }: { item: GridCardItem; index: number }) => (
      <TvFocusable
        onPress={item.onPress}
        hasTVPreferredFocus={index === 0 && (activeTab === 'favorites' || activeTab === 'history')}
        focusScale={1.05}
        focusColor={TV_THEME.focusBorder}
        style={[styles.gridCard, { width: gridCardWidth }]}
      >
        <View style={[styles.gridThumb, { backgroundColor: item.fallbackColor }]}>
          {item.thumbnailUrl ? (
            <OptimizedImage uri={item.thumbnailUrl} style={StyleSheet.absoluteFill} recyclingKey={item.id} />
          ) : (
            <Text style={{ fontSize: 36 }}>{item.fallbackEmoji}</Text>
          )}
          {item.badgeText ? (
            <View style={styles.gridBadge}>
              <Text style={styles.gridBadgeText}>{item.badgeText}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.gridMeta}>
          <Text style={[styles.gridTitle, { fontSize: metrics.cardTitleSize }]} numberOfLines={2}>
            {item.title}
          </Text>
          {item.subtitle ? (
            <Text style={styles.gridSub} numberOfLines={1}>
              {item.subtitle}
            </Text>
          ) : null}
        </View>
      </TvFocusable>
    ),
    [activeTab, gridCardWidth, metrics.cardTitleSize],
  )

  const renderGridTab = () => {
    const padX = metrics.overscanX
    const padY = metrics.overscanY
    const cols = metrics.gridColumns
    const langs = [
      { id: 'all', label: '🌐 Toutes' },
      { id: 'fr', label: '🇫🇷 Français' },
      { id: 'ar', label: '🇸🇦 Arabe' },
      { id: 'en', label: '🇬🇧 Anglais' },
    ]

    const heading =
      activeTab === 'playlists'
        ? '🎬 Toutes les Playlists'
        : activeTab === 'videos'
          ? '🍿 Catalogue Vidéos'
          : activeTab === 'favorites'
            ? '❤️ Mes Favoris'
            : '⏱️ Historique de lecture'

    const emptyMessage =
      activeTab === 'playlists'
        ? 'Aucune playlist approuvée dans cette catégorie.'
        : activeTab === 'videos'
          ? 'Aucune vidéo approuvée trouvée pour ce filtre.'
          : activeTab === 'favorites'
            ? 'Aucune vidéo favorite pour le moment.'
            : 'Aucune vidéo regardée récemment.'

    const headerElement = (
      <View>
        <Text style={[styles.tabHeading, { fontSize: metrics.heroTitleSize * 0.88 }]}>
          {heading}
        </Text>

        {activeTab === 'playlists' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            <TvFocusable
              onPress={() => setSelectedCategory('all')}
              hasTVPreferredFocus
              focusColor={TV_THEME.focusAccent}
              style={[styles.chip, selectedCategory === 'all' && styles.chipActive]}
            >
              <Text style={[styles.chipText, selectedCategory === 'all' && styles.chipTextActive]}>
                Toutes ({playlists.length})
              </Text>
            </TvFocusable>
            {PLAYLIST_CATEGORIES.map((cat) => (
              <TvFocusable
                key={cat.id}
                onPress={() => setSelectedCategory(cat.id)}
                focusColor={TV_THEME.focusAccent}
                style={[styles.chip, selectedCategory === cat.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, selectedCategory === cat.id && styles.chipTextActive]}>
                  {cat.emoji} {cat.label}
                </Text>
              </TvFocusable>
            ))}
          </ScrollView>
        ) : activeTab === 'videos' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {langs.map((l, i) => (
              <TvFocusable
                key={l.id}
                onPress={() => setSelectedLang(l.id)}
                hasTVPreferredFocus={i === 0}
                focusColor={TV_THEME.focusAccent}
                style={[styles.chip, selectedLang === l.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, selectedLang === l.id && styles.chipTextActive]}>
                  {l.label}
                </Text>
              </TvFocusable>
            ))}
          </ScrollView>
        ) : null}
      </View>
    )

    return (
      <FlatList
        ref={gridListRef}
        key={`tv-grid-${activeTab}-cols-${cols}`}
        data={activeGridData}
        keyExtractor={(item) => item.id}
        numColumns={cols}
        ListHeaderComponent={headerElement}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>{emptyMessage}</Text>
            {(activeTab === 'favorites' || activeTab === 'history') ? (
              <TvFocusable
                style={styles.ctaBackBtn}
                focusColor={TV_THEME.gold}
                hasTVPreferredFocus
                onPress={() => handleSelectTab('home')}
              >
                <Text style={styles.ctaBackBtnText}>Découvrir l&apos;accueil</Text>
              </TvFocusable>
            ) : null}
          </View>
        }
        contentContainerStyle={{
          paddingHorizontal: padX,
          paddingTop: padY,
          paddingBottom: padY * 1.6,
        }}
        columnWrapperStyle={{
          gap: metrics.cardGap,
          marginBottom: metrics.cardGap,
          justifyContent: 'flex-start',
        }}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        renderItem={renderGridCard}
      />
    )
  }

  const renderHomeSection = useCallback(
    ({ item, index }: { item: HomeRowSection; index: number }) => (
      <TvContentRow
        title={item.title}
        emoji={item.emoji}
        items={item.items}
        metrics={metrics}
        onPressItem={handleRowItemPress}
        onFocusRow={() => {
          try {
            homeListRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.12 })
          } catch {
            // Ignore before layout
          }
        }}
      />
    ),
    [metrics, handleRowItemPress],
  )

  const homeHeader = useMemo(() => {
    if (!featuredPlaylist) {
      return (
        <View style={[styles.emptyHomeHero, { marginHorizontal: metrics.overscanX, marginTop: metrics.overscanY }]}>
          <Text style={styles.emptyHomeEmoji}>🎬</Text>
          <Text style={[styles.emptyHomeTitle, { fontSize: metrics.heroTitleSize * 0.85 }]}>
            Aucune vidéo validée pour le moment
          </Text>
          <Text style={[styles.emptyHomeSub, { fontSize: metrics.heroBodySize }]}>
            Un parent peut ajouter et valider des vidéos depuis le Mode Parent 🔒 dans le menu à gauche.
          </Text>
        </View>
      )
    }

    return (
      <View style={{ marginBottom: 22 }}>
        <TvHeroBanner
          title={featuredTitle}
          subtitle="Sélection du jour"
          description={featuredDesc}
          badgeLabel={featuredTheme.channelLabel}
          badgeEmoji={featuredTheme.emoji}
          backdropUri={featuredFirstVideo?.thumbnailUrl}
          metaItems={featuredMeta}
          metrics={metrics}
          onPlay={handlePlayFeatured}
          onMoreInfo={() => setInfoVisible(true)}
          hasPreferredFocus
        />
      </View>
    )
  }, [
    featuredPlaylist,
    featuredTitle,
    featuredDesc,
    featuredTheme,
    featuredFirstVideo?.thumbnailUrl,
    featuredMeta,
    metrics,
    handlePlayFeatured,
  ])

  return (
    <View style={styles.root}>
      {/* Left Streaming Navigation Rail (fixed spacer + overlay expansion) */}
      <TvSidebar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenProfiles={onOpenProfiles}
        onOpenParent={onOpenParent}
        metrics={metrics}
        session={session}
        onTimerExpire={onTimerExpire}
      />

      {/* Main Content Stage */}
      <View style={styles.stage}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={TV_THEME.accent} />
            <Text style={styles.loadingText}>Chargement de ton univers TV… 🎬</Text>
          </View>
        ) : loadError ? (
          <View style={styles.center}>
            <Text style={styles.errorText}>{loadError}</Text>
            <TvFocusable
              style={styles.retryBtn}
              focusColor={TV_THEME.gold}
              onPress={onRetry}
              hasTVPreferredFocus
            >
              <Text style={styles.retryBtnText}>↻ Réessayer</Text>
            </TvFocusable>
          </View>
        ) : activeTab !== 'home' ? (
          renderGridTab()
        ) : (
          <FlatList
            ref={homeListRef}
            data={homeSections}
            keyExtractor={(s) => s.key}
            ListHeaderComponent={homeHeader}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: metrics.overscanY * 2 }}
            initialNumToRender={3}
            maxToRenderPerBatch={3}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            onScrollToIndexFailed={() => {}}
            renderItem={renderHomeSection}
          />
        )}
      </View>

      {/* "Plus d'infos" Modal */}
      <TvInfoModal
        visible={infoVisible}
        playlist={featuredPlaylist}
        title={featuredTitle}
        description={featuredDesc}
        categoryLabel={featuredTheme.channelLabel}
        categoryEmoji={featuredTheme.emoji}
        backdropUri={featuredFirstVideo?.thumbnailUrl}
        onPlay={handlePlayFeatured}
        onOpenPlaylist={
          featuredPlaylist ? () => onOpenPlaylist(featuredPlaylist.id, featuredPlaylist.name) : undefined
        }
        onClose={() => setInfoVisible(false)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: TV_THEME.bg,
  },
  stage: {
    flex: 1,
    backgroundColor: TV_THEME.bg,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  loadingText: {
    color: TV_THEME.textSecondary,
    fontSize: 18,
    fontWeight: '700',
    marginTop: 14,
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 16,
  },
  retryBtn: {
    backgroundColor: TV_THEME.brandBlue,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
  },
  emptyHomeHero: {
    backgroundColor: TV_THEME.bgElevated,
    borderRadius: 20,
    padding: 36,
    borderWidth: 1,
    borderColor: TV_THEME.borderStrong,
    alignItems: 'center',
    gap: 10,
  },
  emptyHomeEmoji: {
    fontSize: 52,
  },
  emptyHomeTitle: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
    textAlign: 'center',
  },
  emptyHomeSub: {
    color: TV_THEME.textSecondary,
    textAlign: 'center',
    maxWidth: 580,
  },
  tabHeading: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
    marginBottom: 18,
  },
  chipsRow: {
    gap: 12,
    paddingVertical: 6,
    marginBottom: 22,
  },
  chip: {
    backgroundColor: TV_THEME.surface,
    borderWidth: 2,
    borderColor: TV_THEME.border,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  chipActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.24)',
    borderColor: TV_THEME.accent,
  },
  chipText: {
    color: TV_THEME.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  chipTextActive: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
  },
  gridCard: {
    backgroundColor: TV_THEME.surface,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: TV_THEME.border,
  },
  gridThumb: {
    width: '100%',
    aspectRatio: 16 / 9,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  gridBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(9, 13, 22, 0.86)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  gridBadgeText: {
    color: TV_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
  gridMeta: {
    padding: 13,
    minHeight: 68,
    justifyContent: 'center',
  },
  gridTitle: {
    color: TV_THEME.textPrimary,
    fontWeight: '800',
  },
  gridSub: {
    color: TV_THEME.textMuted,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
  },
  emptyBox: {
    backgroundColor: TV_THEME.bgElevated,
    borderRadius: 16,
    padding: 36,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: TV_THEME.border,
    gap: 16,
    marginTop: 12,
  },
  emptyText: {
    color: TV_THEME.textSecondary,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  ctaBackBtn: {
    backgroundColor: TV_THEME.brandBlue,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  ctaBackBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
  },
})
