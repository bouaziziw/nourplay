import React, { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  View, Text, StyleSheet, ScrollView, FlatList,
  ActivityIndicator, Platform, BackHandler, StatusBar,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { ChildSessionContext } from '../../hooks/useChildSession'
import { VideoPlayer } from '../../components/VideoPlayer'
import { TvFocusable } from '../../components/TvFocusable'
import { OptimizedImage } from '../../components/OptimizedImage'
import { api, ApiError, PlaylistDetail, PlaylistVideo, VideoSummary } from '../../api'
import { classifyViewingDenial, VIEWING_DENIAL_COPY, type ViewingDenialKind } from '../../utils/viewingDenial'
import { getPlaylistTheme } from '../../utils/channelTheme'
import { TV_THEME, useIsTV, useTvLayoutMetrics } from '../../utils/tv'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { IconText } from '../../components/IconText'
import { AlarmClock, ChevronLeft, Clapperboard, Heart, Lock, Moon, Pause, Play, RotateCw, SkipForward, Star, Tv, type LucideIcon } from 'lucide-react-native'

const DENIAL_ICONS: Record<ViewingDenialKind, LucideIcon> = {
  DAILY_LIMIT: Star,
  OUTSIDE_SCHEDULE: AlarmClock,
  BEDTIME: Moon,
  BLOCKED: Pause,
}

type Props = NativeStackScreenProps<RootStackParamList, 'Watch'>

const THUMB_CARD_WIDTH = 170
const THUMB_CARD_GAP = 12

function formatDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  return m > 0 ? `${m}m` : `${sec}s`
}

interface CarouselThumbProps {
  item: PlaylistVideo
  index: number
  isActive: boolean
  isTV: boolean
  onSelect: (id: string) => void
  onFocusItem: (index: number) => void
}

const CarouselThumbCard = memo(function CarouselThumbCard({
  item,
  index,
  isActive,
  isTV,
  onSelect,
  onFocusItem,
}: CarouselThumbProps) {
  return (
    <TvFocusable
      style={[
        styles.thumbCard,
        isTV && styles.tvThumbCard,
        isActive && (isTV ? styles.tvThumbCardActive : styles.thumbCardActive),
      ]}
      focusScale={1.06}
      onFocus={() => onFocusItem(index)}
      onPress={() => {
        if (!isActive) onSelect(item.video.id)
      }}
    >
      <View style={styles.thumbBox}>
        {item.video.thumbnailUrl ? (
          <OptimizedImage uri={item.video.thumbnailUrl} variant="card" style={styles.thumbImg} recyclingKey={item.video.id} />
        ) : (
          <View style={styles.thumbPlaceholder}>
            <Clapperboard size={24} color="rgba(255,255,255,0.7)" strokeWidth={1.5} />
          </View>
        )}

        {isActive ? (
          <View style={styles.playingBadge}>
            <IconText icon={Play} fill size={11} gap={4} style={styles.playingText}>En cours</IconText>
          </View>
        ) : null}

        <View style={styles.posBadge}>
          <Text style={styles.posBadgeText}>{index + 1}</Text>
        </View>

        {item.video.durationSec ? (
          <View style={styles.durBadge}>
            <Text style={styles.durBadgeText}>{formatDuration(item.video.durationSec)}</Text>
          </View>
        ) : null}
      </View>

      <Text style={[styles.thumbTitle, isTV && styles.tvThumbTitle]} numberOfLines={2}>
        {item.video.title}
      </Text>
    </TvFocusable>
  )
})

/** Phone fullscreen choice, kept across next-video navigation (TV is always fullscreen). */
let phoneFullscreenPreference = false

/** Videos found unplayable this app session (survives navigation.replace between videos). */
const unavailableVideoIds = new Set<string>()

export default function WatchScreen({ route, navigation }: Props) {
  const { videoId, playlistId, fallbackVideo } = route.params
  const auth = useContext(AuthContext)
  const childCtx = useContext(ChildSessionContext)
  const isTV = useIsTV()
  const tvMetrics = useTvLayoutMetrics()
  const carouselRef = useRef<FlatList<PlaylistVideo> | null>(null)

  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null)
  const [directVideo, setDirectVideo] = useState<VideoSummary | null>(fallbackVideo ?? null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [viewingDenial, setViewingDenial] = useState<ViewingDenialKind | null>(null)
  const [isLoved, setIsLoved] = useState(false)
  const [favoriteLoading, setFavoriteLoading] = useState(false)
  const [isFullscreen, setIsFullscreenState] = useState<boolean>(() => isTV || phoneFullscreenPreference)

  // navigation.replace() remounts this screen for every next video: keep the phone user's
  // fullscreen choice instead of dropping out of fullscreen on each auto-advance.
  const setIsFullscreen = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setIsFullscreenState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next
      if (!isTV) phoneFullscreenPreference = value
      return value
    })
  }, [isTV])

  useEffect(() => {
    setIsFullscreenState(isTV || phoneFullscreenPreference)
  }, [videoId, isTV])

  useEffect(() => {
    navigation.setOptions({ headerShown: false })
  }, [navigation])

  // Remote BACK exits fullscreen first before leaving the screen
  useEffect(() => {
    if (!isFullscreen) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setIsFullscreen(false)
      return true
    })
    return () => sub.remove()
  }, [isFullscreen, setIsFullscreen])

  const loadVideoData = useCallback(() => {
    if (!auth?.token) {
      setLoading(false)
      return () => {}
    }
    let active = true
    const profileId = childCtx?.session?.profileId
    setLoadError('')

    if (playlistId) {
      api.playlists.getById(auth.token, playlistId, { profileId })
        .then((data) => {
          if (active) setPlaylist(data)
        })
        .catch((err) => {
          if (!active) return
          const kind = err instanceof ApiError ? classifyViewingDenial(err.status, err.message, err) : null
          if (kind) setViewingDenial(kind)
          else setLoadError('Impossible de charger la playlist vidéo.')
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    } else {
      // Always ask the server: it enforces bedtime, schedule, daily limit and parent blocks. A cached
      // card (fallbackVideo) only pre-fills the title; it never authorizes playback by itself.
      api.videos.getById(auth.token, videoId, profileId)
        .then((v) => {
          if (active) setDirectVideo(v)
        })
        .catch((err) => {
          if (!active) return
          const kind = err instanceof ApiError ? classifyViewingDenial(err.status, err.message, err) : null
          if (kind) setViewingDenial(kind)
          else setLoadError('Impossible de charger cette vidéo. Vérifiez votre connexion.')
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }

    return () => {
      active = false
    }
  }, [auth?.token, playlistId, videoId, childCtx?.session?.profileId])

  useEffect(() => {
    return loadVideoData()
  }, [loadVideoData])

  useEffect(() => {
    let active = true
    const token = auth?.token
    const profileId = childCtx?.session?.profileId
    if (!token || !profileId) return
    api.favorites.list(token, profileId)
      .then((items) => {
        if (active) setIsLoved(items.some((f) => f.videoId === videoId))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [auth?.token, childCtx?.session?.profileId, videoId])

  const handleToggleFavorite = async () => {
    const token = auth?.token
    const profileId = childCtx?.session?.profileId
    const next = !isLoved
    setIsLoved(next)
    if (!token || !profileId || favoriteLoading) return
    setFavoriteLoading(true)
    try {
      if (next) {
        await api.favorites.add(token, profileId, videoId)
      } else {
        await api.favorites.remove(token, profileId, videoId)
      }
    } catch {
      setIsLoved(!next)
    } finally {
      setFavoriteLoading(false)
    }
  }

  const handleWatched = useCallback((durationSec: number, completed: boolean) => {
    const token = auth?.token
    const profileId = childCtx?.session?.profileId
    if (!token || !profileId) return
    api.users.recordWatch(token, profileId, {
      videoId,
      durationWatchedSec: durationSec,
      completed,
      deviceType: Platform.OS,
      deviceName: isTV ? 'Android TV' : `Mobile ${Platform.OS}`,
      actionType: 'WATCH',
    }).catch((err: unknown) => {
      // Pause, plage horaire ou heure du coucher refusées par le serveur : on arrête la lecture.
      const kind = err instanceof ApiError ? classifyViewingDenial(err.status, err.message, err) : null
      if (kind) childCtx?.applyRemoteState({ isViewingBlocked: true })
    })
  }, [auth?.token, childCtx, videoId, isTV])

  // Parent block/unblock/limit changes are applied app-wide by ChildRealtimeBridge (AppNavigator),
  // which unmounts this screen (and playback) while viewing is paused.

  const sorted = useMemo(
    () =>
      playlist
        ? [...playlist.playlistVideos]
            .filter((pv) => !pv.video.validationStatus || pv.video.validationStatus === 'APPROVED')
            .filter((pv) => pv.video.id === videoId || !unavailableVideoIds.has(pv.video.id))
            .sort((a, b) => a.position - b.position)
        : [],
    [playlist, videoId],
  )
  const currentIdx = sorted.findIndex((pv) => pv.video.id === videoId)
  const candidateVideo = sorted[currentIdx]?.video ?? directVideo ?? fallbackVideo ?? null
  const isApprovedForChild =
    !candidateVideo?.validationStatus || candidateVideo.validationStatus === 'APPROVED'
  // A server denial is terminal: cached or fallback data must never reach the player after it.
  const video = isApprovedForChild && !viewingDenial ? candidateVideo : null
  const nextVideo = sorted[currentIdx + 1]?.video ?? null

  const theme = playlist ? getPlaylistTheme(playlist.name) : null

  // Videos whose owner disabled embedding / removed them: skipped for this session so the
  // child never lands on them again. (Server-side flag for the parent: see follow-up.)
  const handleUnavailable = useCallback((kind: string) => {
    unavailableVideoIds.add(videoId)
    // Permanent, video-level failures are recorded server-side so they are hidden from every
    // child view and flagged to the parent. Region/age restrictions are viewer-specific: not sent.
    if (auth?.token && (kind === 'embed-disabled' || kind === 'removed')) {
      api.videos.reportEmbedStatus(auth.token, videoId, kind).catch(() => {})
    }
  }, [videoId, auth?.token])

  const handleSelectVideo = useCallback(
    (nextId: string) => {
      if (playlistId) {
        navigation.replace('Watch', { videoId: nextId, playlistId })
      }
    },
    [navigation, playlistId],
  )

  const handleFocusCarouselItem = useCallback((index: number) => {
    try {
      carouselRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.3 })
    } catch {
      // Ignore out-of-range scroll before layout
    }
  }, [])

  if (loading) {
    return (
      <View style={[styles.center, isTV && { backgroundColor: TV_THEME.bg }]}>
        <ActivityIndicator size="large" color="#38bdf8" />
        <Text style={[styles.loadingText, isTV && { color: TV_THEME.textSecondary }]}>
          Lancement de la vidéo…
        </Text>
      </View>
    )
  }

  if (viewingDenial) {
    const copy = VIEWING_DENIAL_COPY[viewingDenial]
    const DenialIcon = DENIAL_ICONS[viewingDenial]
    return (
      <SafeAreaView style={[styles.center, isTV && { backgroundColor: TV_THEME.bg }]}>
        <DenialIcon size={48} color="#38bdf8" strokeWidth={1.5} style={{ marginBottom: 12 }} />
        <Text style={[styles.notFound, isTV && { color: TV_THEME.textPrimary }]}>{copy.title}</Text>
        <Text style={[styles.notFound, { fontSize: 16 }, isTV && { color: TV_THEME.textPrimary }]}>{copy.message}</Text>
        <TvFocusable
          onPress={() => navigation.goBack()}
          style={styles.backHomeBtn}
          focusColor={TV_THEME.focusAccent}
          hasTVPreferredFocus
        >
          <Text style={styles.backHomeText}>‹ Retour</Text>
        </TvFocusable>
      </SafeAreaView>
    )
  }

  if (loadError || !video) {
    return (
      <SafeAreaView style={[styles.center, isTV && { backgroundColor: TV_THEME.bg }]}>
        {isApprovedForChild ? <Clapperboard size={48} color="#94a3b8" strokeWidth={1.5} style={{ marginBottom: 12 }} /> : <Lock size={48} color="#94a3b8" strokeWidth={1.5} style={{ marginBottom: 12 }} />}
        <Text style={[styles.notFound, isTV && { color: TV_THEME.textPrimary }]}>
          {!isApprovedForChild
            ? 'Cette vidéo est en attente de validation parentale.'
            : loadError || 'Vidéo introuvable ou indisponible.'}
        </Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {loadError ? (
            <TvFocusable
              onPress={() => {
                setLoading(true)
                loadVideoData()
              }}
              style={styles.backHomeBtn}
              focusColor={TV_THEME.gold}
              hasTVPreferredFocus
            >
              <IconText icon={RotateCw} style={styles.backHomeText}>Réessayer</IconText>
            </TvFocusable>
          ) : null}
          <TvFocusable
            onPress={() => navigation.goBack()}
            style={styles.backHomeBtn}
            focusColor={TV_THEME.focusAccent}
            hasTVPreferredFocus={!loadError}
          >
            <Text style={styles.backHomeText}>‹ Retour aux vidéos</Text>
          </TvFocusable>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView
      style={[
        styles.safe,
        isTV && styles.tvSafe,
        isFullscreen && styles.safeFullscreen,
      ]}
      edges={isFullscreen ? [] : ['top', 'bottom']}
    >
      <StatusBar hidden={isFullscreen} />

      {!isFullscreen ? (
        <View
          style={[
            styles.topBar,
            isTV && [
              styles.tvTopBar,
              { paddingHorizontal: tvMetrics.overscanX, paddingTop: Math.round(tvMetrics.overscanY * 0.5) },
            ],
          ]}
        >
          <TvFocusable
            onPress={() => navigation.goBack()}
            focusColor={TV_THEME.focusAccent}
            focusScale={1.06}
            style={[styles.backBtn, isTV && styles.tvBackBtn]}
          >
            <ChevronLeft size={22} color={isTV ? TV_THEME.accent : '#1c90d8'} strokeWidth={2.75} />
            <Text style={[styles.backBtnText, isTV && { color: TV_THEME.textPrimary, fontSize: 15 }]}>Retour</Text>
          </TvFocusable>

          {playlist ? (
            <View style={[styles.playlistBadgePill, isTV && styles.tvPlaylistBadgePill]}>
              <Tv size={14} color={isTV ? '#bae6fd' : '#0369a1'} strokeWidth={2.25} />
              <Text style={[styles.playlistBadgeName, isTV && { color: '#bae6fd', fontSize: 14 }]} numberOfLines={1}>
                {playlist.name}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Dedicated player stage outside ScrollView so fullscreen surface never freezes or overflows */}
      <View
        style={[
          styles.playerStage,
          !isFullscreen && styles.playerCard,
          !isFullscreen && isTV && [
            styles.playerCardTV,
            {
              maxWidth: Math.min(
                tvMetrics.width - tvMetrics.overscanX * 2,
                Math.round(tvMetrics.height * 0.45 * (16 / 9)),
                860,
              ),
            },
          ],
          !isFullscreen && !isTV && styles.playerCardMobileMargin,
          isFullscreen && styles.playerCardFullscreen,
        ]}
      >
        <VideoPlayer
          key={videoId}
          embedUrl={video.embedUrl}
          title={video.title}
          onWatched={handleWatched}
          onNext={nextVideo && playlistId ? () => handleSelectVideo(nextVideo.id) : undefined}
          onUnavailable={handleUnavailable}
          isFullscreen={isFullscreen}
          onToggleFullscreen={() => setIsFullscreen((prev) => !prev)}
        />
      </View>

      {!isFullscreen ? (
        <ScrollView
          style={styles.detailsScroll}
          contentContainerStyle={[
            styles.scroll,
            isTV && {
              paddingHorizontal: tvMetrics.overscanX,
              paddingBottom: tvMetrics.overscanY,
              gap: 18,
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.infoCard, isTV && styles.tvInfoCard]}>
            <View style={styles.titleRow}>
              <Text style={[styles.videoTitle, isTV && styles.tvVideoTitle]}>{video.title}</Text>
              <TvFocusable
                onPress={() => { void handleToggleFavorite() }}
                focusColor={TV_THEME.gold}
                focusScale={1.06}
                style={[styles.loveBtn, isLoved && styles.loveBtnActive]}
              >
                <Heart size={16} color={isLoved ? '#ffffff' : '#fb7185'} fill={isLoved ? '#ffffff' : 'none'} strokeWidth={2.25} />
                <Text style={[styles.loveText, isLoved && styles.loveTextActive]}>
                  {isLoved ? 'J\'adore !' : 'J\'aime'}
                </Text>
              </TvFocusable>
            </View>
          </View>

          {nextVideo && playlistId ? (
            <TvFocusable
              style={[styles.nextBigButton, isTV && styles.tvNextBigButton]}
              focusColor={TV_THEME.gold}
              focusScale={1.03}
              onPress={() => handleSelectVideo(nextVideo.id)}
            >
              <View style={styles.nextBigIconBox}>
                <SkipForward size={20} color="#ffffff" fill="#ffffff" />
              </View>
              <View style={styles.nextBigTextBox}>
                <Text style={[styles.nextBigLabel, isTV && { color: TV_THEME.accent }]}>Vidéo suivante</Text>
                <Text style={[styles.nextBigTitle, isTV && { color: TV_THEME.textPrimary, fontSize: 17 }]} numberOfLines={1}>
                  {nextVideo.title}
                </Text>
              </View>
              <Text style={[styles.nextBigArrow, isTV && { color: TV_THEME.accent }]}>›</Text>
            </TvFocusable>
          ) : null}

          {sorted.length > 1 ? (
            <View style={[styles.carouselSection, isTV && styles.tvCarouselSection]}>
              <View style={styles.carouselHeader}>
                <Text style={[styles.carouselTitle, isTV && { color: TV_THEME.textPrimary, fontSize: 18 }]}>
                  Toutes les vidéos ({sorted.length})
                </Text>
                <Text style={[styles.carouselCounter, isTV && { color: TV_THEME.accent, fontSize: 14 }]}>
                  {currentIdx + 1} / {sorted.length}
                </Text>
              </View>

              <FlatList
                ref={carouselRef}
                data={sorted}
                horizontal
                keyExtractor={(item) => item.video.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.carouselScroll}
                ItemSeparatorComponent={() => <View style={{ width: THUMB_CARD_GAP }} />}
                initialNumToRender={5}
                maxToRenderPerBatch={5}
                windowSize={5}
                removeClippedSubviews={false}
                getItemLayout={(_, index) => ({
                  length: THUMB_CARD_WIDTH + THUMB_CARD_GAP,
                  offset: (THUMB_CARD_WIDTH + THUMB_CARD_GAP) * index,
                  index,
                })}
                renderItem={({ item, index }) => (
                  <CarouselThumbCard
                    item={item}
                    index={index}
                    isActive={item.video.id === videoId}
                    isTV={isTV}
                    onSelect={handleSelectVideo}
                    onFocusItem={handleFocusCarouselItem}
                  />
                )}
              />
            </View>
          ) : null}
        </ScrollView>
      ) : null}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  tvSafe: { backgroundColor: TV_THEME.bg },
  safeFullscreen: { backgroundColor: '#000000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#ffffff' },
  loadingText: { marginTop: 12, fontSize: 14, fontWeight: '700', color: '#64748b' },
  notFound: { fontSize: 16, fontWeight: '700', color: '#000000', marginBottom: 16 },
  backHomeBtn: { backgroundColor: '#0284c7', borderRadius: 16, paddingHorizontal: 18, paddingVertical: 10 },
  backHomeText: { color: '#ffffff', fontWeight: '800', fontSize: 14 },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.06)',
  },
  tvTopBar: {
    backgroundColor: TV_THEME.bg,
    borderBottomColor: TV_THEME.border,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  tvBackBtn: {
    backgroundColor: TV_THEME.surface,
    borderColor: TV_THEME.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  backBtnText: { fontSize: 13, fontWeight: '700', color: '#000000' },
  playlistBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(28, 144, 216, 0.1)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxWidth: '60%',
    borderWidth: 1,
    borderColor: 'rgba(28, 144, 216, 0.25)',
  },
  tvPlaylistBadgePill: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderColor: 'rgba(56, 189, 248, 0.38)',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  playlistBadgeName: { fontSize: 12, fontWeight: '800', color: '#1c90d8' },

  detailsScroll: { flex: 1 },
  scroll: { padding: 14, gap: 14, paddingBottom: 32 },
  playerStage: {
    width: '100%',
    backgroundColor: '#000000',
  },
  playerCard: {
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  playerCardMobileMargin: {
    marginHorizontal: 14,
    marginTop: 12,
    width: undefined,
  },
  playerCardTV: {
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: TV_THEME.border,
    maxWidth: 920,
    width: '100%',
    alignSelf: 'center',
    marginTop: 10,
  },
  playerCardFullscreen: {
    borderRadius: 0,
    borderWidth: 0,
    maxWidth: undefined,
    width: '100%',
    height: '100%',
    flex: 1,
    overflow: 'hidden',
  },
  infoCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  tvInfoCard: {
    backgroundColor: TV_THEME.surface,
    borderColor: TV_THEME.border,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  videoTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: '#000000',
    lineHeight: 22,
  },
  tvVideoTitle: {
    fontSize: 22,
    lineHeight: 28,
    color: TV_THEME.textPrimary,
  },
  loveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(244, 63, 94, 0.15)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.3)',
  },
  loveBtnActive: { backgroundColor: '#f43f5e', borderColor: '#f43f5e' },
  loveText: { fontSize: 13, fontWeight: '800', color: '#fb7185' },
  loveTextActive: { color: '#ffffff' },

  nextBigButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  tvNextBigButton: {
    backgroundColor: TV_THEME.surface,
    borderColor: TV_THEME.border,
    borderWidth: 2,
  },
  nextBigIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  nextBigTextBox: { flex: 1 },
  nextBigLabel: { fontSize: 11, fontWeight: '800', color: '#0284c7', textTransform: 'uppercase', letterSpacing: 0.6 },
  nextBigTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  nextBigArrow: { fontSize: 28, fontWeight: '900', color: '#0284c7', marginLeft: 8 },

  carouselSection: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 20,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.08)',
  },
  tvCarouselSection: {
    backgroundColor: TV_THEME.bgElevated,
    borderColor: TV_THEME.border,
    paddingVertical: 18,
  },
  carouselHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  carouselTitle: { fontSize: 15, fontWeight: '800', color: '#000000' },
  carouselCounter: { fontSize: 12, fontWeight: '700', color: '#1c90d8' },
  carouselScroll: { paddingHorizontal: 14, paddingVertical: 10 },
  thumbCard: {
    width: THUMB_CARD_WIDTH,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.08)',
    backgroundColor: '#ffffff',
  },
  tvThumbCard: {
    backgroundColor: TV_THEME.surface,
    borderColor: TV_THEME.border,
    borderWidth: 2,
  },
  thumbCardActive: {
    borderColor: '#1c90d8',
    borderWidth: 2,
    backgroundColor: 'rgba(28, 144, 216, 0.1)',
  },
  tvThumbCardActive: {
    borderColor: TV_THEME.accent,
    borderWidth: 2,
    backgroundColor: 'rgba(56, 189, 248, 0.18)',
  },
  thumbBox: { width: '100%', aspectRatio: 16 / 9, position: 'relative' },
  thumbImg: { width: '100%', height: '100%' },
  thumbPlaceholder: { backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' },
  playingBadge: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(2, 132, 199, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playingText: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  posBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  posBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
  durBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  durBadgeText: { color: '#ffffff', fontSize: 9, fontWeight: '700' },
  thumbTitle: { fontSize: 12, fontWeight: '700', color: '#000000', padding: 8, lineHeight: 16 },
  tvThumbTitle: { color: TV_THEME.textPrimary, fontSize: 13, fontWeight: '800' },
})
