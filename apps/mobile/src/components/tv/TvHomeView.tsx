import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  BackHandler,
  type ScrollViewInstance,
} from 'react-native'
import type {
  InProgressItem,
  PlaylistSummary,
  VideoFavorite,
  VideoSearchResult,
  VideoSummary,
  WatchHistoryItem,
} from '../../api'
import { getPlaylistTheme } from '../../utils/channelTheme'
import { PLAYLIST_CATEGORIES, unpackPlaylistDescription } from '../../utils/playlistCategory'
import { TV_THEME, useTvLayoutMetrics } from '../../utils/tv'
import { TvFocusable } from '../TvFocusable'
import { OptimizedImage, prefetchImages } from '../OptimizedImage'
import { TvSidebar, type TvTabKey } from './TvSidebar'
import { TvHeroBanner } from './TvHeroBanner'
import { TvInfoModal } from './TvInfoModal'
import { TvContentRow, type TvRowItem } from './TvContentRow'

const FALLBACK_CARDS = [
  { id: 'alphabet', name: "Apprendre l'Alphabet", color: '#0369a1', emoji: '🔤' },
  { id: 'contes', name: 'Contes & Sagesse', color: '#3730a3', emoji: '🌙' },
  { id: 'sciences', name: 'Découverte des Sciences', color: '#0e7490', emoji: '🚀' },
  { id: 'chansons', name: 'Chansons Douces', color: '#9d174d', emoji: '🎵' },
]

function formatDuration(sec?: number | null): string | undefined {
  if (!sec || sec <= 0) return undefined
  const m = Math.floor(sec / 60)
  return m > 0 ? `${m} min` : `${sec}s`
}

interface Props {
  playlists: PlaylistSummary[]
  inProgress: InProgressItem[]
  recentVideos: VideoSearchResult[]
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
  recentVideos,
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
  const scrollRef = useRef<ScrollViewInstance | null>(null)
  const rowOffsetsRef = useRef<Record<string, number>>({})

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
        scrollRef.current?.scrollTo({ y: 0, animated: true })
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [infoVisible, activeTab])

  // Prefetch visible thumbnails into memory-disk cache
  useEffect(() => {
    const uris: Array<string | null | undefined> = [
      ...playlists.slice(0, 8).map((p) => p.playlistVideos?.[0]?.video?.thumbnailUrl),
      ...inProgress.slice(0, 6).map((ip) => ip.video.thumbnailUrl),
      ...recentVideos.slice(0, 8).map((v) => v.thumbnailUrl),
      ...favorites.slice(0, 6).map((f) => f.video.thumbnailUrl),
    ]
    prefetchImages(uris)
  }, [playlists, inProgress, recentVideos, favorites])

  const featuredPlaylist = useMemo(() => {
    if (playlists.length === 0) return null
    return playlists.find((p) => p.playlistVideos && p.playlistVideos.length > 0) || playlists[0]
  }, [playlists])

  const featuredFirstVideo = featuredPlaylist?.playlistVideos?.[0]?.video
  const featuredTheme = useMemo(
    () =>
      featuredPlaylist
        ? getPlaylistTheme(featuredPlaylist.name, featuredPlaylist.description)
        : getPlaylistTheme('Les Histoires Éducatives'),
    [featuredPlaylist],
  )

  const featuredTitle = featuredPlaylist
    ? featuredPlaylist.name
    : 'Les Histoires Éducatives'

  const featuredDesc = useMemo(() => {
    const clean = featuredPlaylist?.description
      ? unpackPlaylistDescription(featuredPlaylist.description, featuredPlaylist.name).cleanDescription
      : ''
    return (
      clean ||
      'Contenu vérifié et adapté aux enfants, sans publicité, sélectionné pour apprendre et rêver en famille.'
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

  // Lookup maps for quick row press handling
  const videoMap = useMemo(() => {
    const map = new Map<string, VideoSummary>()
    for (const v of recentVideos) map.set(v.id, v)
    for (const ip of inProgress) {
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
    for (const f of favorites) map.set(f.video.id, f.video)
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
  }, [recentVideos, inProgress, favorites, history])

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

  // Row 2: Nouveautés (videos)
  const newVideoItems = useMemo<TvRowItem[]>(() => {
    if (recentVideos.length > 0) {
      return recentVideos.slice(0, 16).map((v) => ({
        id: `video:${v.id}`,
        title: v.title,
        subtitle: v.language ? v.language.toUpperCase() : 'Vidéo approuvée',
        thumbnailUrl: v.thumbnailUrl,
        badgeText: formatDuration(v.durationSec),
      }))
    }
    // Fallback: extract unique preview videos from playlists
    const seen = new Set<string>()
    const items: TvRowItem[] = []
    for (const pl of playlists) {
      for (const pv of pl.playlistVideos ?? []) {
        if (seen.has(pv.video.id)) continue
        seen.add(pv.video.id)
        items.push({
          id: `plvideo:${pl.id}:${pv.video.id}`,
          title: pv.video.title,
          subtitle: pl.name,
          thumbnailUrl: pv.video.thumbnailUrl,
          badgeText: formatDuration(pv.video.durationSec),
        })
      }
    }
    return items.slice(0, 16)
  }, [recentVideos, playlists])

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
        fallbackColor: FALLBACK_CARDS[idx % FALLBACK_CARDS.length].color,
        fallbackEmoji: theme.emoji,
      }
    })
  }, [])

  const allPlaylistItems = useMemo<TvRowItem[]>(() => {
    if (playlists.length > 0) return toPlaylistRowItems(playlists)
    return FALLBACK_CARDS.map((c) => ({
      id: `fallback:${c.id}`,
      title: c.name,
      subtitle: 'Sélection NourPlay',
      fallbackColor: c.color,
      fallbackEmoji: c.emoji,
    }))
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

  const handleRowItemPress = useCallback(
    (item: TvRowItem) => {
      if (item.id.startsWith('playlist:')) {
        const id = item.id.slice('playlist:'.length)
        onOpenPlaylist(id, item.title)
        return
      }
      if (item.id.startsWith('plvideo:')) {
        const [, plId, vidId] = item.id.split(':')
        onPlayVideo(vidId, plId)
        return
      }
      if (item.id.startsWith('resume:') || item.id.startsWith('video:')) {
        const vidId = item.id.split(':')[1]
        onPlayVideo(vidId, undefined, videoMap.get(vidId))
        return
      }
      if (item.id.startsWith('fallback:')) {
        handlePlayFeatured()
      }
    },
    [onOpenPlaylist, onPlayVideo, videoMap, handlePlayFeatured],
  )

  const scrollToRow = useCallback((rowKey: string) => {
    const y = rowOffsetsRef.current[rowKey]
    if (typeof y === 'number') {
      scrollRef.current?.scrollTo({
        y: Math.max(0, y - 48),
        animated: true,
      })
    }
  }, [])

  const registerRowY = (key: string) => (e: { nativeEvent: { layout: { y: number } } }) => {
    rowOffsetsRef.current[key] = e.nativeEvent.layout.y
  }

  const handleSelectTab = useCallback((tab: TvTabKey) => {
    setActiveTab(tab)
    scrollRef.current?.scrollTo({ y: 0, animated: false })
  }, [])

  // Filtered grids for Playlists / Videos tabs
  const filteredPlaylists = useMemo(() => {
    if (selectedCategory === 'all') return playlists
    return playlists.filter((pl) => unpackPlaylistDescription(pl.description, pl.name).category === selectedCategory)
  }, [playlists, selectedCategory])

  const filteredVideos = useMemo(() => {
    if (selectedLang === 'all') return recentVideos
    return recentVideos.filter((v) => (v.language || '').toLowerCase() === selectedLang)
  }, [recentVideos, selectedLang])

  const renderGridTab = () => {
    const padX = metrics.overscanX
    const padY = metrics.overscanY
    const cols = metrics.gridColumns
    const cardPercent = `${Math.floor(96 / cols)}%` as `${number}%`

    if (activeTab === 'playlists') {
      return (
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: padX, paddingVertical: padY }}
        >
          <Text style={[styles.tabHeading, { fontSize: metrics.heroTitleSize * 0.88 }]}>
            🎬 Toutes les Playlists
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            <TvFocusable
              onPress={() => setSelectedCategory('all')}
              hasTVPreferredFocus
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
                style={[styles.chip, selectedCategory === cat.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, selectedCategory === cat.id && styles.chipTextActive]}>
                  {cat.emoji} {cat.label}
                </Text>
              </TvFocusable>
            ))}
          </ScrollView>

          {filteredPlaylists.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>Aucune playlist dans cette catégorie.</Text>
            </View>
          ) : (
            <View style={styles.gridWrap}>
              {filteredPlaylists.map((pl, idx) => {
                const theme = getPlaylistTheme(pl.name, pl.description)
                const thumb = pl.playlistVideos?.[0]?.video?.thumbnailUrl
                const count = pl._count?.playlistVideos ?? pl.playlistVideos?.length ?? 0
                return (
                  <TvFocusable
                    key={pl.id}
                    onPress={() => onOpenPlaylist(pl.id, pl.name)}
                    focusScale={1.05}
                    style={[styles.gridCard, { width: cardPercent }]}
                  >
                    <View
                      style={[
                        styles.gridThumb,
                        { backgroundColor: FALLBACK_CARDS[idx % FALLBACK_CARDS.length].color },
                      ]}
                    >
                      {thumb ? (
                        <OptimizedImage uri={thumb} style={StyleSheet.absoluteFill} recyclingKey={pl.id} />
                      ) : (
                        <Text style={{ fontSize: 36 }}>{theme.emoji}</Text>
                      )}
                      <View style={styles.gridBadge}>
                        <Text style={styles.gridBadgeText}>{count} vidéos</Text>
                      </View>
                    </View>
                    <View style={styles.gridMeta}>
                      <Text style={styles.gridTitle} numberOfLines={1}>{pl.name}</Text>
                      <Text style={styles.gridSub} numberOfLines={1}>{theme.emoji} {theme.channelLabel}</Text>
                    </View>
                  </TvFocusable>
                )
              })}
            </View>
          )}
        </ScrollView>
      )
    }

    if (activeTab === 'videos') {
      const langs = [
        { id: 'all', label: '🌐 Toutes' },
        { id: 'fr', label: '🇫🇷 Français' },
        { id: 'ar', label: '🇸🇦 Arabe' },
        { id: 'en', label: '🇬🇧 Anglais' },
      ]
      return (
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: padX, paddingVertical: padY }}
        >
          <Text style={[styles.tabHeading, { fontSize: metrics.heroTitleSize * 0.88 }]}>
            🍿 Catalogue Vidéos
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {langs.map((l, i) => (
              <TvFocusable
                key={l.id}
                onPress={() => setSelectedLang(l.id)}
                hasTVPreferredFocus={i === 0}
                style={[styles.chip, selectedLang === l.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, selectedLang === l.id && styles.chipTextActive]}>
                  {l.label}
                </Text>
              </TvFocusable>
            ))}
          </ScrollView>

          {filteredVideos.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>Aucune vidéo trouvée pour ce filtre.</Text>
            </View>
          ) : (
            <View style={styles.gridWrap}>
              {filteredVideos.map((v) => (
                <TvFocusable
                  key={v.id}
                  onPress={() => onPlayVideo(v.id, undefined, v)}
                  focusScale={1.05}
                  style={[styles.gridCard, { width: cardPercent }]}
                >
                  <View style={styles.gridThumb}>
                    {v.thumbnailUrl ? (
                      <OptimizedImage uri={v.thumbnailUrl} style={StyleSheet.absoluteFill} recyclingKey={v.id} />
                    ) : (
                      <Text style={{ fontSize: 34 }}>🎥</Text>
                    )}
                    {v.durationSec ? (
                      <View style={styles.gridBadge}>
                        <Text style={styles.gridBadgeText}>{formatDuration(v.durationSec)}</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.gridMeta}>
                    <Text style={styles.gridTitle} numberOfLines={2}>{v.title}</Text>
                  </View>
                </TvFocusable>
              ))}
            </View>
          )}
        </ScrollView>
      )
    }

    if (activeTab === 'favorites') {
      return (
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: padX, paddingVertical: padY }}
        >
          <Text style={[styles.tabHeading, { fontSize: metrics.heroTitleSize * 0.88 }]}>
            ❤️ Mes Favoris
          </Text>
          {favorites.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>Aucune vidéo favorite pour le moment.</Text>
              <TvFocusable
                style={styles.ctaBackBtn}
                hasTVPreferredFocus
                onPress={() => handleSelectTab('home')}
              >
                <Text style={styles.ctaBackBtnText}>Découvrir l&apos;accueil</Text>
              </TvFocusable>
            </View>
          ) : (
            <View style={styles.gridWrap}>
              {favorites.map((fav, idx) => (
                <TvFocusable
                  key={fav.id}
                  onPress={() => onPlayVideo(fav.video.id, undefined, fav.video)}
                  hasTVPreferredFocus={idx === 0}
                  focusScale={1.05}
                  style={[styles.gridCard, { width: cardPercent }]}
                >
                  <View style={styles.gridThumb}>
                    {fav.video.thumbnailUrl ? (
                      <OptimizedImage
                        uri={fav.video.thumbnailUrl}
                        style={StyleSheet.absoluteFill}
                        recyclingKey={fav.video.id}
                      />
                    ) : (
                      <Text style={{ fontSize: 34 }}>❤️</Text>
                    )}
                    {fav.video.durationSec ? (
                      <View style={styles.gridBadge}>
                        <Text style={styles.gridBadgeText}>{formatDuration(fav.video.durationSec)}</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.gridMeta}>
                    <Text style={styles.gridTitle} numberOfLines={2}>{fav.video.title}</Text>
                  </View>
                </TvFocusable>
              ))}
            </View>
          )}
        </ScrollView>
      )
    }

    // History tab
    return (
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: padX, paddingVertical: padY }}
      >
        <Text style={[styles.tabHeading, { fontSize: metrics.heroTitleSize * 0.88 }]}>
          ⏱️ Historique de lecture
        </Text>
        {history.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>Aucune vidéo regardée récemment.</Text>
            <TvFocusable
              style={styles.ctaBackBtn}
              hasTVPreferredFocus
              onPress={() => handleSelectTab('home')}
            >
              <Text style={styles.ctaBackBtnText}>Découvrir l&apos;accueil</Text>
            </TvFocusable>
          </View>
        ) : (
          <View style={styles.gridWrap}>
            {history.map((h, idx) => (
              <TvFocusable
                key={h.id}
                onPress={() => onPlayVideo(h.video.id, undefined, videoMap.get(h.video.id))}
                hasTVPreferredFocus={idx === 0}
                focusScale={1.05}
                style={[styles.gridCard, { width: cardPercent }]}
              >
                <View style={styles.gridThumb}>
                  {h.video.thumbnailUrl ? (
                    <OptimizedImage
                      uri={h.video.thumbnailUrl}
                      style={StyleSheet.absoluteFill}
                      recyclingKey={h.video.id}
                    />
                  ) : (
                    <Text style={{ fontSize: 34 }}>📺</Text>
                  )}
                  <View style={styles.gridBadge}>
                    <Text style={styles.gridBadgeText}>
                      {h.completed ? '✓ Terminé' : 'Revoir'}
                    </Text>
                  </View>
                </View>
                <View style={styles.gridMeta}>
                  <Text style={styles.gridTitle} numberOfLines={2}>{h.video.title}</Text>
                </View>
              </TvFocusable>
            ))}
          </View>
        )}
      </ScrollView>
    )
  }

  return (
    <View style={styles.root}>
      {/* Left Streaming Navigation Rail */}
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
            <TvFocusable style={styles.retryBtn} onPress={onRetry} hasTVPreferredFocus>
              <Text style={styles.retryBtnText}>↻ Réessayer</Text>
            </TvFocusable>
          </View>
        ) : activeTab !== 'home' ? (
          renderGridTab()
        ) : (
          <ScrollView
            ref={scrollRef}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: metrics.overscanY * 2 }}
          >
            {/* 1. Featured Hero Banner */}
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

            {/* 2. Horizontal Streaming Rows */}
            <View style={styles.rowsContainer}>
              {inProgressItems.length > 0 ? (
                <View onLayout={registerRowY('resume')}>
                  <TvContentRow
                    title="Reprendre la lecture"
                    emoji="⏯️"
                    items={inProgressItems}
                    metrics={metrics}
                    onPressItem={handleRowItemPress}
                    onFocusRow={() => scrollToRow('resume')}
                  />
                </View>
              ) : null}

              {newVideoItems.length > 0 ? (
                <View onLayout={registerRowY('new')}>
                  <TvContentRow
                    title="Nouveautés & Vidéos"
                    emoji="✨"
                    items={newVideoItems}
                    metrics={metrics}
                    onPressItem={handleRowItemPress}
                    onFocusRow={() => scrollToRow('new')}
                  />
                </View>
              ) : null}

              <View onLayout={registerRowY('playlists')}>
                <TvContentRow
                  title="Playlists pour Enfants"
                  emoji="🎬"
                  items={allPlaylistItems}
                  metrics={metrics}
                  onPressItem={handleRowItemPress}
                  onFocusRow={() => scrollToRow('playlists')}
                />
              </View>

              {favoriteItems.length > 0 ? (
                <View onLayout={registerRowY('favorites')}>
                  <TvContentRow
                    title="Mes Favoris"
                    emoji="❤️"
                    items={favoriteItems}
                    metrics={metrics}
                    onPressItem={handleRowItemPress}
                    onFocusRow={() => scrollToRow('favorites')}
                  />
                </View>
              ) : null}

              {categoryRows.map(({ cat, items }) => (
                <View key={cat.id} onLayout={registerRowY(`cat:${cat.id}`)}>
                  <TvContentRow
                    title={cat.label}
                    emoji={cat.emoji}
                    items={items}
                    metrics={metrics}
                    onPressItem={handleRowItemPress}
                    onFocusRow={() => scrollToRow(`cat:${cat.id}`)}
                  />
                </View>
              ))}
            </View>
          </ScrollView>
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
  rowsContainer: {
    paddingTop: 22,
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
  tabHeading: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
    marginBottom: 16,
  },
  chipsRow: {
    gap: 10,
    paddingVertical: 6,
    marginBottom: 20,
  },
  chip: {
    backgroundColor: TV_THEME.surface,
    borderWidth: 1,
    borderColor: TV_THEME.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
  },
  chipActive: {
    backgroundColor: TV_THEME.primary,
    borderColor: TV_THEME.primary,
  },
  chipText: {
    color: TV_THEME.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  chipTextActive: {
    color: TV_THEME.primaryText,
    fontWeight: '900',
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  gridCard: {
    borderRadius: 14,
    backgroundColor: TV_THEME.surface,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: TV_THEME.border,
  },
  gridThumb: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#13233d',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  gridBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(9, 13, 22, 0.84)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  gridBadgeText: {
    color: TV_THEME.textPrimary,
    fontSize: 11,
    fontWeight: '800',
  },
  gridMeta: {
    padding: 12,
  },
  gridTitle: {
    color: TV_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  gridSub: {
    color: TV_THEME.textMuted,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 3,
  },
  emptyBox: {
    backgroundColor: TV_THEME.surface,
    borderRadius: 18,
    padding: 36,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: TV_THEME.border,
    gap: 16,
  },
  emptyText: {
    color: TV_THEME.textSecondary,
    fontSize: 16,
    fontWeight: '700',
  },
  ctaBackBtn: {
    backgroundColor: TV_THEME.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  ctaBackBtnText: {
    color: TV_THEME.primaryText,
    fontSize: 15,
    fontWeight: '900',
  },
})
