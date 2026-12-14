import React, { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  View, Text, FlatList, StyleSheet,
  ActivityIndicator, findNodeHandle,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { ChildSessionContext } from '../../hooks/useChildSession'
import { api, PlaylistVideo } from '../../api'
import { getPlaylistTheme } from '../../utils/channelTheme'
import { TvFocusable } from '../../components/TvFocusable'
import { OptimizedImage, prefetchImages } from '../../components/OptimizedImage'
import { TV_THEME, useIsTV, useTvLayoutMetrics } from '../../utils/tv'
import { computeTvGridCardWidth } from '../../utils/tvLayout'
import { unpackPlaylistDescription } from '../../utils/playlistCategory'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { IconText } from '../../components/IconText'
import { Clapperboard, Film, Play, RotateCw, Tv } from 'lucide-react-native'

type Props = NativeStackScreenProps<RootStackParamList, 'ChildPlaylistDetail'>

function formatDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  return m > 0 ? `${m}m` : `${sec}s`
}

interface VideoCardProps {
  pv: PlaylistVideo
  index: number
  isTV: boolean
  tvCardWidth: number
  tvTitleSize: number
  nextFocusUpHandle?: number
  onRegisterFirstCard?: (node: View | null) => void
  onPressVideo: (videoId: string) => void
  onFocusCard: (index: number) => void
}

const VideoCardItem = memo(function VideoCardItem({
  pv,
  index,
  isTV,
  tvCardWidth,
  tvTitleSize,
  nextFocusUpHandle,
  onRegisterFirstCard,
  onPressVideo,
  onFocusCard,
}: VideoCardProps) {
  return (
    <TvFocusable
      ref={index === 0 ? onRegisterFirstCard : undefined}
      style={[
        isTV ? styles.tvCard : styles.card,
        isTV && { width: tvCardWidth, flexGrow: 0, flexShrink: 0 },
      ]}
      focusScale={1.05}
      focusColor={TV_THEME.focusBorder}
      nextFocusUp={nextFocusUpHandle}
      onFocus={() => onFocusCard(index)}
      onPress={() => onPressVideo(pv.video.id)}
    >
      <View style={styles.thumbWrapper}>
        {pv.video.thumbnailUrl ? (
          <OptimizedImage
            uri={pv.video.thumbnailUrl}
            variant="card"
            style={styles.thumb}
            recyclingKey={pv.video.id}
          />
        ) : (
          <View style={[styles.thumb, styles.thumbPlaceholder]}>
            <Clapperboard size={30} color="rgba(255,255,255,0.7)" strokeWidth={1.5} />
          </View>
        )}

        <View style={styles.playOverlay} pointerEvents="none">
          <View style={[styles.playBtn, isTV && styles.tvPlayBtn]}>
            <Play size={16} color="#ffffff" fill="#ffffff" style={{ marginLeft: 2 }} />
          </View>
        </View>

        <View style={styles.positionBadge}>
          <Text style={styles.positionText}>{index + 1}</Text>
        </View>

        {pv.video.durationSec ? (
          <View style={styles.durationBadge}>
            <Text style={styles.durationText}>{formatDuration(pv.video.durationSec)}</Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.info, isTV && styles.tvInfo]}>
        <Text style={[styles.videoTitle, isTV && [styles.tvVideoTitle, { fontSize: tvTitleSize }]]} numberOfLines={2}>
          {pv.video.title}
        </Text>
      </View>
    </TvFocusable>
  )
})

export default function ChildPlaylistDetailScreen({ route, navigation }: Props) {
  const { playlistId, playlistName } = route.params
  const auth = useContext(AuthContext)
  const childCtx = useContext(ChildSessionContext)
  const profileId = childCtx?.session?.profileId
  const isTV = useIsTV()
  const tvMetrics = useTvLayoutMetrics()
  const listRef = useRef<FlatList<PlaylistVideo> | null>(null)

  const [backHandle, setBackHandle] = useState<number | undefined>(undefined)
  const [playAllHandle, setPlayAllHandle] = useState<number | undefined>(undefined)
  const [firstCardHandle, setFirstCardHandle] = useState<number | undefined>(undefined)

  const [videos, setVideos] = useState<PlaylistVideo[]>([])
  const [totalVideos, setTotalVideos] = useState(0)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [playlistDescription, setPlaylistDescription] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const theme = useMemo(
    () => getPlaylistTheme(playlistName, playlistDescription),
    [playlistName, playlistDescription],
  )
  const cleanDescription = useMemo(
    () => unpackPlaylistDescription(playlistDescription, playlistName).cleanDescription,
    [playlistDescription, playlistName],
  )

  const columns = isTV ? tvMetrics.gridColumns : 2
  const tvCardWidth = useMemo(
    () => (isTV ? computeTvGridCardWidth(tvMetrics, { withSidebar: false }) : 0),
    [isTV, tvMetrics],
  )
  const hasMore = page < pages

  const setBackNode = useCallback((node: View | null) => {
    const h = node ? findNodeHandle(node) : null
    const next = typeof h === 'number' ? h : undefined
    setBackHandle((prev) => (prev === next ? prev : next))
  }, [])

  const setPlayAllNode = useCallback((node: View | null) => {
    const h = node ? findNodeHandle(node) : null
    const next = typeof h === 'number' ? h : undefined
    setPlayAllHandle((prev) => (prev === next ? prev : next))
  }, [])

  const setFirstCardNode = useCallback((node: View | null) => {
    const h = node ? findNodeHandle(node) : null
    const next = typeof h === 'number' ? h : undefined
    setFirstCardHandle((prev) => (prev === next ? prev : next))
  }, [])

  const filterApproved = useCallback((items: PlaylistVideo[]) => {
    return items.filter((pv) => !pv.video.validationStatus || pv.video.validationStatus === 'APPROVED')
  }, [])

  const loadInitial = useCallback(() => {
    if (!auth?.token) return
    setLoadError('')
    Promise.all([
      api.playlists.getById(auth.token, playlistId, { page: 1, limit: 1, profileId }),
      api.playlists.getVideos(auth.token, playlistId, { page: 1, limit: 24, profileId }),
    ])
      .then(([pl, vPage]) => {
        setPlaylistDescription(pl.description)
        const approved = filterApproved(vPage.items)
        setVideos(approved)
        setTotalVideos(vPage.total)
        setPage(vPage.page)
        setPages(vPage.pages)
        if (isTV) {
          prefetchImages(approved.map((pv) => pv.video.thumbnailUrl), 10)
        }
      })
      .catch(() => {
        setLoadError('Impossible de charger les vidéos de cette playlist.')
      })
      .finally(() => setLoading(false))
  }, [auth?.token, playlistId, profileId, isTV, filterApproved])

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loadingMore || !auth?.token) return
    setLoadingMore(true)
    api.playlists.getVideos(auth.token, playlistId, { page: page + 1, limit: 24, profileId })
      .then((vPage) => {
        const approved = filterApproved(vPage.items)
        setVideos((prev) => [
          ...prev,
          ...approved.filter((item) => !prev.some((p) => p.video.id === item.video.id)),
        ])
        setPage(vPage.page)
        setPages(vPage.pages)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }, [hasMore, loadingMore, auth?.token, playlistId, page, profileId, filterApproved])

  const handlePlayAll = useCallback(() => {
    if (videos.length > 0) {
      navigation.push('Watch', { videoId: videos[0].video.id, playlistId })
    }
  }, [navigation, videos, playlistId])

  const handlePressVideo = useCallback(
    (videoId: string) => {
      navigation.push('Watch', { videoId, playlistId })
    },
    [navigation, playlistId],
  )

  const handleFocusHeader = useCallback(() => {
    try {
      listRef.current?.scrollToOffset({ offset: 0, animated: true })
    } catch {
      // Ignore before layout
    }
  }, [])

  const handleFocusCard = useCallback(
    (index: number) => {
      const rowIndex = Math.floor(index / columns)
      try {
        listRef.current?.scrollToIndex({ index: rowIndex, animated: true, viewPosition: 0.28 })
      } catch {
        // Ignore if index not measured yet
      }
    },
    [columns],
  )

  useEffect(() => {
    navigation.setOptions({ headerShown: false })
  }, [navigation])

  useEffect(() => {
    loadInitial()
  }, [loadInitial])

  const renderVideoItem = useCallback(
    ({ item: pv, index }: { item: PlaylistVideo; index: number }) => (
      <VideoCardItem
        pv={pv}
        index={index}
        isTV={isTV}
        tvCardWidth={tvCardWidth}
        tvTitleSize={tvMetrics.cardTitleSize}
        nextFocusUpHandle={index < columns ? (playAllHandle ?? backHandle) : undefined}
        onRegisterFirstCard={index === 0 ? setFirstCardNode : undefined}
        onPressVideo={handlePressVideo}
        onFocusCard={handleFocusCard}
      />
    ),
    [
      isTV,
      tvCardWidth,
      tvMetrics.cardTitleSize,
      columns,
      playAllHandle,
      backHandle,
      setFirstCardNode,
      handlePressVideo,
      handleFocusCard,
    ],
  )

  if (loading) {
    return (
      <View style={[styles.center, isTV && { backgroundColor: TV_THEME.bg }]}>
        <ActivityIndicator size="large" color="#38bdf8" />
        <Text style={[styles.loadingText, isTV && { color: TV_THEME.textSecondary }]}>
          Ouverture de la playlist…
        </Text>
      </View>
    )
  }

  const heroBackdrop = videos[0]?.video.thumbnailUrl
  const tvPosterWidth = Math.round(280 * Math.min(tvMetrics.scale, 1.45))

  const heroBannerBlock = (
    <View
      style={[
        styles.heroBanner,
        isTV && styles.tvHeroBanner,
      ]}
    >
      {isTV && heroBackdrop ? (
        <>
          <OptimizedImage uri={heroBackdrop} variant="hero" priority="high" style={StyleSheet.absoluteFill} />
          <View style={styles.tvHeroScrim} pointerEvents="none" />
        </>
      ) : null}

      <View style={[styles.heroRow, !isTV && { display: 'flex' }]}>
        <View style={[styles.heroContent, { zIndex: 2, flex: isTV ? 1 : undefined }]}>
          <View style={styles.heroTopBadges}>
            <View style={[styles.channelPill, isTV && styles.tvChannelPill]}>
              <Text style={styles.channelEmoji}>{theme.emoji}</Text>
              <Text style={[styles.channelLabel, isTV && { color: '#bae6fd', fontSize: 13 }]}>{theme.channelLabel}</Text>
            </View>
            <View style={styles.heroCountBadge}>
              <IconText icon={Film} gap={5} style={styles.heroCount}>
                {totalVideos} vidéo{totalVideos !== 1 ? 's' : ''}
              </IconText>
            </View>
          </View>

          <Text style={[styles.heroTitle, isTV && { fontSize: tvMetrics.heroTitleSize * 0.9 }]} numberOfLines={2}>
            {playlistName}
          </Text>
          {isTV && cleanDescription ? (
            <Text style={[styles.tvHeroDesc, { fontSize: tvMetrics.heroBodySize }]} numberOfLines={2}>
              {cleanDescription}
            </Text>
          ) : null}

          {videos.length > 0 ? (
            <TvFocusable
              ref={isTV ? setPlayAllNode : undefined}
              onPress={handlePlayAll}
              onFocus={isTV ? handleFocusHeader : undefined}
              nextFocusUp={backHandle}
              nextFocusDown={firstCardHandle}
              style={[styles.playAllButton, isTV && styles.tvPlayAllButton]}
              focusColor={TV_THEME.focusBorder}
              focusScale={1.06}
              hasTVPreferredFocus
            >
              <Play size={17} color="#090D16" fill="#090D16" />
              <Text style={[styles.playAllText, isTV && styles.tvPlayAllText]}>Tout regarder</Text>
            </TvFocusable>
          ) : null}
        </View>

        {isTV && heroBackdrop ? (
          <View style={[styles.tvHeroPosterFrame, { width: tvPosterWidth }]}>
            <OptimizedImage
              uri={heroBackdrop}
              variant="card"
              priority="high"
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : null}
      </View>
    </View>
  )

  return (
    <View style={[styles.container, isTV && styles.tvContainer]}>
      <SafeAreaView style={[styles.safe, isTV && styles.tvSafe]} edges={['top', 'bottom']}>
        <View
          style={[
            styles.topBar,
            isTV && [
              styles.tvTopBar,
              {
                paddingHorizontal: tvMetrics.overscanX,
                paddingTop: Math.round(tvMetrics.overscanY * 0.65),
                paddingBottom: 12,
              },
            ],
          ]}
        >
          <TvFocusable
            ref={isTV ? setBackNode : undefined}
            onPress={() => navigation.goBack()}
            onFocus={isTV ? handleFocusHeader : undefined}
            nextFocusDown={playAllHandle ?? firstCardHandle}
            style={[styles.backButton, isTV && styles.tvBackButton]}
            focusColor={TV_THEME.focusAccent}
            hasTVPreferredFocus={videos.length === 0}
          >
            <Text style={[styles.backArrow, isTV && { color: TV_THEME.accent }]}>‹</Text>
            <Text style={[styles.backText, isTV && { color: TV_THEME.textPrimary, fontSize: 16 }]}>Retour</Text>
          </TvFocusable>

          <View style={[styles.channelPill, isTV && styles.tvChannelPill]}>
            <Text style={styles.channelEmoji}>{theme.emoji}</Text>
            <Text style={[styles.channelLabel, isTV && { color: '#bae6fd', fontSize: 14 }]}>{theme.channelLabel}</Text>
          </View>
        </View>

        {!isTV ? heroBannerBlock : null}

        {loadError ? (
          <View style={styles.center}>
            <Text style={[styles.emptyText, isTV && { color: '#fca5a5', marginBottom: 14 }]}>{loadError}</Text>
            <TvFocusable
              onPress={() => {
                setLoading(true)
                loadInitial()
              }}
              style={styles.retryBtn}
              focusColor={TV_THEME.gold}
              hasTVPreferredFocus
            >
              <IconText icon={RotateCw} style={styles.retryBtnText}>Réessayer</IconText>
            </TvFocusable>
          </View>
        ) : videos.length === 0 ? (
          <View style={styles.center}>
            {isTV ? <View style={{ width: '100%', paddingHorizontal: tvMetrics.overscanX }}>{heroBannerBlock}</View> : null}
            <Clapperboard size={48} color="#94a3b8" strokeWidth={1.5} style={{ marginBottom: 12 }} />
            <Text style={[styles.emptyText, isTV && { color: TV_THEME.textSecondary }]}>
              Aucune vidéo validée dans cette playlist pour le moment.
            </Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            key={`playlist-cols-${columns}`}
            data={videos}
            keyExtractor={(pv) => pv.video.id}
            ListHeaderComponent={
              isTV ? (
                <View style={styles.tvListHeader}>
                  {heroBannerBlock}
                  <IconText
                    icon={Tv}
                    gap={10}
                    style={[styles.tvEpisodesHeading, { fontSize: tvMetrics.sectionTitleSize }]}
                    containerStyle={{ justifyContent: 'flex-start' }}
                  >
                    Épisodes ({totalVideos})
                  </IconText>
                </View>
              ) : undefined
            }
            contentContainerStyle={[
              styles.list,
              isTV && {
                paddingHorizontal: tvMetrics.overscanX,
                paddingBottom: tvMetrics.overscanY * 1.6,
                paddingTop: 8,
              },
            ]}
            numColumns={columns}
            columnWrapperStyle={
              isTV
                ? { gap: tvMetrics.cardGap, marginBottom: tvMetrics.cardGap, justifyContent: 'flex-start' }
                : styles.row
            }
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.4}
            initialNumToRender={isTV ? 8 : 10}
            maxToRenderPerBatch={isTV ? 8 : 10}
            windowSize={5}
            removeClippedSubviews={false}
            onScrollToIndexFailed={() => {}}
            ListFooterComponent={
              loadingMore || hasMore ? (
                <View style={styles.footerLoader}>
                  <ActivityIndicator size="small" color="#38bdf8" />
                </View>
              ) : undefined
            }
            renderItem={renderVideoItem}
          />
        )}
      </SafeAreaView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#ffffff' },
  tvContainer: { backgroundColor: TV_THEME.bg },
  safe: { flex: 1, backgroundColor: '#ffffff' },
  tvSafe: { backgroundColor: TV_THEME.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
  },
  tvTopBar: {
    backgroundColor: TV_THEME.bg,
    borderBottomColor: TV_THEME.border,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  tvBackButton: {
    backgroundColor: TV_THEME.surface,
    borderColor: TV_THEME.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  backArrow: { fontSize: 24, fontWeight: '900', color: '#1c90d8', lineHeight: 26 },
  backText: { fontSize: 13, fontWeight: '700', color: '#000000' },
  channelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(28, 144, 216, 0.1)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(28, 144, 216, 0.25)',
  },
  tvChannelPill: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderColor: 'rgba(56, 189, 248, 0.38)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
  },
  channelEmoji: { fontSize: 15 },
  channelLabel: { fontSize: 12, fontWeight: '800', color: '#1c90d8' },

  tvListHeader: {
    marginBottom: 16,
    marginTop: 8,
    gap: 18,
  },
  tvEpisodesHeading: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  heroBanner: {
    padding: 20,
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 12,
    backgroundColor: '#162d4a',
    borderRadius: 16,
    overflow: 'hidden',
    position: 'relative',
  },
  tvHeroBanner: {
    padding: 24,
    marginHorizontal: 0,
    marginTop: 0,
    marginBottom: 0,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: TV_THEME.borderStrong,
    backgroundColor: TV_THEME.bgElevated,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 24,
  },
  tvHeroPosterFrame: {
    aspectRatio: 16 / 9,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: TV_THEME.borderStrong,
    backgroundColor: '#0f172a',
    zIndex: 2,
  },
  tvHeroScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(9, 13, 22, 0.84)',
  },
  heroContent: { alignItems: 'flex-start', maxWidth: 720 },
  heroTopBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 10,
  },
  heroCountBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  heroTitle: { fontSize: 22, fontWeight: '900', color: '#ffffff', letterSpacing: -0.5, marginBottom: 6 },
  tvHeroDesc: {
    color: TV_THEME.textSecondary,
    lineHeight: 22,
    maxWidth: 640,
    marginBottom: 14,
  },
  heroCount: { fontSize: 13, fontWeight: '800', color: '#e0f2fe' },
  playAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fbbf24',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 6,
  },
  tvPlayAllButton: {
    backgroundColor: TV_THEME.gold,
    paddingHorizontal: 26,
    paddingVertical: 13,
    borderRadius: 14,
  },
  playAllText: { fontSize: 14, fontWeight: '900', color: '#090D16' },
  tvPlayAllText: { fontSize: 16, fontWeight: '900', color: '#090D16' },

  list: { paddingHorizontal: 16, paddingBottom: 28 },
  row: { justifyContent: 'space-between', marginBottom: 14 },
  footerLoader: { paddingVertical: 16, alignItems: 'center' },
  card: {
    width: '48.5%',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  tvCard: {
    backgroundColor: TV_THEME.surface,
    borderColor: TV_THEME.border,
    borderWidth: 2,
    borderRadius: 16,
    overflow: 'hidden',
  },
  thumbWrapper: { width: '100%', aspectRatio: 16 / 9, position: 'relative' },
  thumb: { width: '100%', height: '100%' },
  thumbPlaceholder: { backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center' },
  playOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.16)',
  },
  playBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(28, 144, 216, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tvPlayBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(9, 13, 22, 0.85)',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.55)',
  },
  positionBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(9, 13, 22, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  positionText: { color: '#ffffff', fontSize: 12, fontWeight: '800' },
  durationBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(9, 13, 22, 0.84)',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  durationText: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  info: { padding: 10 },
  tvInfo: { paddingHorizontal: 14, paddingVertical: 12, minHeight: 66, justifyContent: 'center' },
  videoTitle: { fontSize: 13, fontWeight: '700', color: '#000000', lineHeight: 18 },
  tvVideoTitle: { lineHeight: 21, color: TV_THEME.textPrimary, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { marginTop: 12, fontSize: 15, fontWeight: '700', color: '#64748b' },
  emptyText: { fontSize: 16, color: '#64748b', textAlign: 'center', fontWeight: '600' },
  retryBtn: {
    backgroundColor: TV_THEME.brandBlue,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  retryBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
})
