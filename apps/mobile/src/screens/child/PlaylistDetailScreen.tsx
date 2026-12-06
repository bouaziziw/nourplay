import React, { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  View, Text, FlatList, StyleSheet,
  ActivityIndicator, Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { api, PlaylistVideo } from '../../api'
import { getPlaylistTheme } from '../../utils/channelTheme'
import { TvFocusable } from '../../components/TvFocusable'
import { OptimizedImage, prefetchImages } from '../../components/OptimizedImage'
import { TV_THEME, useIsTV, useTvLayoutMetrics } from '../../utils/tv'
import { unpackPlaylistDescription } from '../../utils/playlistCategory'
import type { RootStackParamList } from '../../navigation/AppNavigator'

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
  columns: number
  onPressVideo: (videoId: string) => void
  onFocusCard: (index: number) => void
}

const VideoCardItem = memo(function VideoCardItem({
  pv,
  index,
  isTV,
  columns,
  onPressVideo,
  onFocusCard,
}: VideoCardProps) {
  return (
    <TvFocusable
      style={[
        styles.card,
        isTV && styles.tvCard,
        isTV && { width: `${Math.floor(96 / columns)}%`, marginHorizontal: '1%' },
      ]}
      focusScale={1.06}
      onFocus={() => onFocusCard(index)}
      onPress={() => onPressVideo(pv.video.id)}
    >
      <View style={styles.thumbWrapper}>
        {pv.video.thumbnailUrl ? (
          <OptimizedImage uri={pv.video.thumbnailUrl} style={styles.thumb} recyclingKey={pv.video.id} />
        ) : (
          <View style={[styles.thumb, styles.thumbPlaceholder]}>
            <Text style={{ fontSize: 28 }}>🎥</Text>
          </View>
        )}

        <View style={styles.playOverlay}>
          <View style={styles.playBtn}>
            <Text style={styles.playBtnIcon}>▶</Text>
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

      <View style={styles.info}>
        <Text style={[styles.videoTitle, isTV && styles.tvVideoTitle]} numberOfLines={2}>
          {pv.video.title}
        </Text>
      </View>
    </TvFocusable>
  )
})

export default function ChildPlaylistDetailScreen({ route, navigation }: Props) {
  const { playlistId, playlistName } = route.params
  const auth = useContext(AuthContext)
  const isTV = useIsTV()
  const tvMetrics = useTvLayoutMetrics()
  const listRef = useRef<FlatList<PlaylistVideo> | null>(null)

  const [videos, setVideos] = useState<PlaylistVideo[]>([])
  const [totalVideos, setTotalVideos] = useState(0)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [playlistDescription, setPlaylistDescription] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const theme = useMemo(
    () => getPlaylistTheme(playlistName, playlistDescription),
    [playlistName, playlistDescription],
  )
  const cleanDescription = useMemo(
    () => unpackPlaylistDescription(playlistDescription, playlistName).cleanDescription,
    [playlistDescription, playlistName],
  )

  const columns = isTV ? tvMetrics.gridColumns : 2
  const hasMore = page < pages

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loadingMore || !auth?.token) return
    setLoadingMore(true)
    api.playlists.getVideos(auth.token, playlistId, { page: page + 1, limit: 24 })
      .then((vPage) => {
        setVideos((prev) => [
          ...prev,
          ...vPage.items.filter((item) => !prev.some((p) => p.video.id === item.video.id)),
        ])
        setPage(vPage.page)
        setPages(vPage.pages)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }, [hasMore, loadingMore, auth?.token, playlistId, page])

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

  const handleFocusCard = useCallback(
    (index: number) => {
      const rowIndex = Math.floor(index / columns)
      try {
        listRef.current?.scrollToIndex({ index: rowIndex * columns, animated: true, viewPosition: 0.25 })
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
    let active = true
    if (!auth?.token) return
    Promise.all([
      api.playlists.getById(auth.token, playlistId, { page: 1, limit: 1 }),
      api.playlists.getVideos(auth.token, playlistId, { page: 1, limit: 24 }),
    ])
      .then(([pl, vPage]) => {
        if (!active) return
        setPlaylistDescription(pl.description)
        setVideos(vPage.items)
        setTotalVideos(vPage.total)
        setPage(vPage.page)
        setPages(vPage.pages)
        if (isTV) {
          prefetchImages(vPage.items.slice(0, 12).map((pv) => pv.video.thumbnailUrl))
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [auth?.token, playlistId, isTV])

  if (loading) {
    return (
      <View style={[styles.center, isTV && { backgroundColor: TV_THEME.bg }]}>
        <ActivityIndicator size="large" color="#38bdf8" />
        <Text style={[styles.loadingText, isTV && { color: TV_THEME.textSecondary }]}>
          Ouverture de la playlist... 🎬
        </Text>
      </View>
    )
  }

  const heroBackdrop = videos[0]?.video.thumbnailUrl

  return (
    <View style={[styles.container, isTV && styles.tvContainer]}>
      <SafeAreaView style={[styles.safe, isTV && styles.tvSafe]} edges={['top', 'bottom']}>
        <View
          style={[
            styles.topBar,
            isTV && [
              styles.tvTopBar,
              { paddingHorizontal: tvMetrics.overscanX, paddingTop: Math.round(tvMetrics.overscanY * 0.6) },
            ],
          ]}
        >
          <TvFocusable
            onPress={() => navigation.goBack()}
            style={[styles.backButton, isTV && styles.tvBackButton]}
            hasTVPreferredFocus={videos.length === 0}
          >
            <Text style={[styles.backArrow, isTV && { color: TV_THEME.accent }]}>‹</Text>
            <Text style={[styles.backText, isTV && { color: TV_THEME.textPrimary, fontSize: 15 }]}>Retour</Text>
          </TvFocusable>

          <View style={[styles.channelPill, isTV && styles.tvChannelPill]}>
            <Text style={styles.channelEmoji}>{theme.emoji}</Text>
            <Text style={[styles.channelLabel, isTV && { color: '#bae6fd', fontSize: 14 }]}>{theme.channelLabel}</Text>
          </View>
        </View>

        <View
          style={[
            styles.heroBanner,
            isTV && [styles.tvHeroBanner, { marginHorizontal: tvMetrics.overscanX }],
          ]}
        >
          {isTV && heroBackdrop ? (
            <>
              <OptimizedImage uri={heroBackdrop} priority="high" style={StyleSheet.absoluteFill} />
              <View style={styles.tvHeroScrim} pointerEvents="none" />
            </>
          ) : null}
          <View style={[styles.heroContent, { zIndex: 2 }]}>
            <Text style={[styles.heroTitle, isTV && { fontSize: tvMetrics.heroTitleSize * 0.9 }]} numberOfLines={2}>
              {playlistName}
            </Text>
            {isTV && cleanDescription ? (
              <Text style={styles.tvHeroDesc} numberOfLines={2}>
                {cleanDescription}
              </Text>
            ) : null}
            <Text style={styles.heroCount}>
              🎬 {totalVideos} vidéo{totalVideos !== 1 ? 's' : ''}
            </Text>

            {videos.length > 0 ? (
              <TvFocusable
                onPress={handlePlayAll}
                style={[styles.playAllButton, isTV && styles.tvPlayAllButton]}
                focusColor={TV_THEME.gold}
                hasTVPreferredFocus
              >
                <Text style={styles.playAllIcon}>▶</Text>
                <Text style={styles.playAllText}>Tout regarder</Text>
              </TvFocusable>
            ) : null}
          </View>
        </View>

        {videos.length === 0 ? (
          <View style={styles.center}>
            <Text style={styles.emptyEmoji}>🎬</Text>
            <Text style={[styles.emptyText, isTV && { color: TV_THEME.textSecondary }]}>
              Aucune vidéo dans cette playlist pour le moment.
            </Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            key={`playlist-cols-${columns}`}
            data={videos}
            keyExtractor={(pv) => pv.video.id}
            contentContainerStyle={[
              styles.list,
              isTV && {
                paddingHorizontal: tvMetrics.overscanX,
                paddingBottom: tvMetrics.overscanY,
                paddingTop: 10,
              },
            ]}
            numColumns={columns}
            columnWrapperStyle={styles.row}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.4}
            initialNumToRender={9}
            maxToRenderPerBatch={9}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            onScrollToIndexFailed={() => {}}
            ListFooterComponent={
              loadingMore || hasMore ? (
                <View style={styles.footerLoader}>
                  <ActivityIndicator size="small" color="#38bdf8" />
                </View>
              ) : undefined
            }
            renderItem={({ item: pv, index }) => (
              <VideoCardItem
                pv={pv}
                index={index}
                isTV={isTV}
                columns={columns}
                onPressVideo={handlePressVideo}
                onFocusCard={handleFocusCard}
              />
            )}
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
    gap: 4,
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
    paddingHorizontal: 18,
    paddingVertical: 10,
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
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  channelEmoji: { fontSize: 15 },
  channelLabel: { fontSize: 12, fontWeight: '800', color: '#1c90d8' },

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
    padding: 28,
    marginTop: 12,
    marginBottom: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: TV_THEME.border,
  },
  tvHeroScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(9, 13, 22, 0.72)',
  },
  heroContent: { alignItems: 'flex-start' },
  heroTitle: { fontSize: 22, fontWeight: '900', color: '#ffffff', letterSpacing: -0.5, marginBottom: 4 },
  tvHeroDesc: {
    fontSize: 15,
    color: TV_THEME.textSecondary,
    lineHeight: 21,
    maxWidth: 640,
    marginBottom: 8,
  },
  heroCount: { fontSize: 13, fontWeight: '700', color: '#bae6fd', marginBottom: 14 },
  playAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fbbf24',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
  tvPlayAllButton: {
    backgroundColor: TV_THEME.primary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
  },
  playAllIcon: { fontSize: 13, color: '#000000' },
  playAllText: { fontSize: 14, fontWeight: '900', color: '#000000' },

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
    marginBottom: 12,
  },
  thumbWrapper: { width: '100%', aspectRatio: 16 / 9, position: 'relative' },
  thumb: { width: '100%', height: '100%' },
  thumbPlaceholder: { backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center' },
  playOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  playBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(28, 144, 216, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtnIcon: { color: '#ffffff', fontSize: 14, marginLeft: 2 },
  positionBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  positionText: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  durationBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  durationText: { color: '#ffffff', fontSize: 10, fontWeight: '700' },
  info: { padding: 10 },
  videoTitle: { fontSize: 13, fontWeight: '700', color: '#000000', lineHeight: 18 },
  tvVideoTitle: { fontSize: 15, lineHeight: 20, color: TV_THEME.textPrimary, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { marginTop: 12, fontSize: 14, fontWeight: '700', color: '#64748b' },
  emptyEmoji: { fontSize: 48, marginBottom: 12 },
  emptyText: { fontSize: 15, color: '#64748b', textAlign: 'center', fontWeight: '600' },
})
