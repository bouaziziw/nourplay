import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  ActivityIndicator, Alert, ScrollView, Modal,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { ChildSessionContext, isWithinSchedule } from '../../hooks/useChildSession'
import { ChildCountdownTimer } from '../../components/ChildCountdownTimer'
import {
  api,
  InProgressItem,
  PlaylistVideo,
  PlaylistSummary,
  VideoFavorite,
  VideoSummary,
  WatchHistoryItem,
} from '../../api'
import { sendLocalScreenTimeNotification } from '../../hooks/usePushNotifications'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { Logo } from '../../components/Logo'
import { TvFocusable } from '../../components/TvFocusable'
import { OptimizedImage } from '../../components/OptimizedImage'
import { TvHomeView, type ChildApprovedVideo } from '../../components/tv/TvHomeView'
import { useIsTV } from '../../utils/tv'
import { getAuthErrorMessage } from '../../utils/authError'
import { unpackPlaylistDescription } from '../../utils/playlistCategory'
import { IconText } from '../../components/IconText'
import { Clapperboard, Heart, Lock, Play } from 'lucide-react-native'

type Props = NativeStackScreenProps<RootStackParamList, 'ChildPlaylists'>

const CARD_PALETTE = ['#0ea5e9', '#0284c7', '#0369a1', '#075985']

export default function ChildPlaylistsScreen({ navigation }: Props) {
  const auth = useContext(AuthContext)
  const childCtx = useContext(ChildSessionContext)
  const session = childCtx?.session
  const isTV = useIsTV()

  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [inProgress, setInProgress] = useState<InProgressItem[]>([])
  const [approvedVideos, setApprovedVideos] = useState<ChildApprovedVideo[]>([])
  const [favorites, setFavorites] = useState<VideoFavorite[]>([])
  const [history, setHistory] = useState<WatchHistoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [showFavorites, setShowFavorites] = useState(false)
  const [favoritesLoading, setFavoritesLoading] = useState(false)
  const violationHandledRef = useRef(false)
  const initialLoadedRef = useRef(false)
  const lastFetchedRef = useRef<{ profileId?: string; at: number }>({ at: 0 })

  const openFavorites = useCallback(() => {
    setShowFavorites(true)
    if (!auth?.token || !session?.profileId) return
    setFavoritesLoading(true)
    api.favorites.list(auth.token, session.profileId)
      .then((favs) => {
        setFavorites(favs.filter((f) => !f.video.validationStatus || f.video.validationStatus === 'APPROVED'))
      })
      .catch(() => setFavorites([]))
      .finally(() => setFavoritesLoading(false))
  }, [auth?.token, session?.profileId])

  const loadPlaylists = useCallback(async (force = false) => {
    if (!auth?.token) return
    const token = auth.token
    let profileId = session?.profileId
    if (
      !force &&
      initialLoadedRef.current &&
      lastFetchedRef.current.profileId === profileId &&
      Date.now() - lastFetchedRef.current.at < 20000
    ) {
      return
    }
    setLoadError('')

    try {
      // Ensure TV always operates under an active, eligible child profile session
      if (isTV && !profileId && childCtx) {
        const profs = await api.users.profiles(token).catch(() => [])
        const eligible = profs.find((p) => !p.isViewingBlocked && isWithinSchedule(p.viewingSchedule))
        if (!eligible) {
          setLoading(false)
          navigation.replace('ProfileSelector')
          return
        }
        await childCtx.set({
          profileId: eligible.id,
          displayName: eligible.displayName,
          ageGroup: eligible.ageGroup,
          dailyLimitMin: eligible.dailyLimitMin,
          sessionLimitMin: eligible.sessionLimitMin,
          viewingSchedule: eligible.viewingSchedule,
        })
        profileId = eligible.id
      }

      if (!isTV) {
        const pl = await api.playlists.list(token, profileId)
        lastFetchedRef.current = { profileId, at: Date.now() }
        setPlaylists(pl)
        setLoading(false)
        initialLoadedRef.current = true
        return
      }

      if (!profileId) {
        // TV without an eligible child profile must never fall back to the parent's unfiltered list.
        setLoading(false)
        navigation.replace('ProfileSelector')
        return
      }

      // TV: ONE request for the visible playlists + first approved videos of each (server applies
      // the age filter, blocks, approval and unavailable-embed rules), in parallel with the
      // in-progress / favorites / history requests. Previously: 1 + N playlist requests in
      // sequential batches of 5, then these three.
      const [home, ip, favs, hist] = await Promise.all([
        api.playlists.childHome(token, profileId, 16),
        profileId
          ? api.users.getInProgress(token, profileId).catch(() => [] as InProgressItem[])
          : Promise.resolve([] as InProgressItem[]),
        profileId
          ? api.favorites.list(token, profileId).catch(() => [] as VideoFavorite[])
          : Promise.resolve([] as VideoFavorite[]),
        profileId
          ? api.users.getWatchHistory(token, profileId, 24).catch(() => [] as WatchHistoryItem[])
          : Promise.resolve([] as WatchHistoryItem[]),
      ])
      const pl = home.playlists
      lastFetchedRef.current = { profileId, at: Date.now() }
      const playlistPages: Array<PromiseSettledResult<{ playlistId: string; playlistName: string; items: PlaylistVideo[] }>> =
        home.pages.map((value) => ({ status: 'fulfilled' as const, value }))

      const seen = new Set<string>()
      const approvedList: ChildApprovedVideo[] = []
      const approvedByPlaylist = new Map<string, { count: number; preview: NonNullable<PlaylistSummary['playlistVideos']> }>()

      for (const res of playlistPages) {
        if (res.status !== 'fulfilled') continue
        const { playlistId, playlistName, items } = res.value
        const approvedItems = items.filter(
          (pv) => !pv.video.validationStatus || pv.video.validationStatus === 'APPROVED',
        )
        approvedByPlaylist.set(playlistId, {
          count: approvedItems.length,
          preview: approvedItems.slice(0, 4).map((pv) => ({
            video: {
              id: pv.video.id,
              title: pv.video.title,
              thumbnailUrl: pv.video.thumbnailUrl,
              durationSec: pv.video.durationSec,
            },
          })),
        })
        for (const pv of approvedItems) {
          if (seen.has(pv.video.id)) continue
          seen.add(pv.video.id)
          approvedList.push({
            ...pv.video,
            playlistId,
            playlistName,
          })
        }
      }

      // Sync playlist previews with strictly approved videos and exclude unapproved/empty playlists
      const filteredPlaylists = approvedByPlaylist.size > 0
        ? pl
            .map((p) => {
              const info = approvedByPlaylist.get(p.id)
              if (!info) return p
              return {
                ...p,
                _count: {
                  ...p._count,
                  playlistVideos: info.count < 16 ? info.count : p._count.playlistVideos,
                },
                playlistVideos: info.preview,
              }
            })
            .filter((p) => {
              const info = approvedByPlaylist.get(p.id)
              return info ? info.count > 0 : (p._count?.playlistVideos ?? 0) > 0
            })
        : []

      setPlaylists(filteredPlaylists)
      setApprovedVideos(approvedList)

      // Child mode strictness: ONLY show resume/favorites/history for approved videos present in parent's playlists
      const isAllowedChildVideo = (videoId: string, validationStatus?: string) => {
        if (validationStatus && validationStatus !== 'APPROVED') return false
        return seen.has(videoId)
      }

      setInProgress(ip.filter((item) => isAllowedChildVideo(item.video.id)))
      setFavorites(favs.filter((item) => isAllowedChildVideo(item.video.id, item.video.validationStatus)))
      setHistory(hist.filter((item) => isAllowedChildVideo(item.video.id)))
      setLoading(false)
      initialLoadedRef.current = true
    } catch (err) {
      setLoadError(getAuthErrorMessage(err, 'Impossible de charger les playlists.'))
      setLoading(false)
    }
  }, [auth?.token, isTV, session?.profileId, childCtx, navigation])

  useFocusEffect(
    useCallback(() => {
      if (!initialLoadedRef.current) {
        setLoading(true)
      }
      void loadPlaylists()
    }, [loadPlaylists]),
  )

  useEffect(() => {
    if (!session) {
      violationHandledRef.current = false
      return
    }

    const checkSessionRules = () => {
      if (violationHandledRef.current) return
      const expired = childCtx?.isSessionExpired() ?? false
      const outsideSchedule = !isWithinSchedule(session.viewingSchedule)
      if (expired || outsideSchedule) {
        violationHandledRef.current = true
        void sendLocalScreenTimeNotification(session.displayName)
        Alert.alert(
          expired ? 'Temps écoulé' : 'Hors horaires autorisés',
          expired
            ? `La session de ${session.displayName} est terminée.`
            : `Le visionnage pour ${session.displayName} n'est plus autorisé à cette heure-ci.`,
          [
            {
              text: 'OK',
              onPress: () => {
                void childCtx?.clear()
                navigation.navigate('ProfileSelector')
              },
            },
          ],
        )
      }
    }

    checkSessionRules()
    const interval = setInterval(checkSessionRules, 60000)
    return () => clearInterval(interval)
  }, [session, childCtx, navigation])

  const featuredPlaylist = useMemo(() => {
    if (playlists.length === 0) return null
    return playlists.find((p) => p.playlistVideos && p.playlistVideos.length > 0) || playlists[0]
  }, [playlists])

  const featuredFirstVideo = featuredPlaylist?.playlistVideos?.[0]?.video

  const featuredTitle = featuredPlaylist
    ? `Sélection du Jour : ${featuredPlaylist.name}`
    : 'Aucune playlist disponible'

  const cleanFeaturedDesc = featuredPlaylist?.description
    ? unpackPlaylistDescription(featuredPlaylist.description, featuredPlaylist.name).cleanDescription
    : ''
  const featuredDesc = featuredPlaylist
    ? cleanFeaturedDesc ||
      'Contenu vérifié et validé par le parent. Durée adaptée et sans publicité.'
    : 'Demandez à un parent d’ajouter et de valider des vidéos depuis son espace.'

  const handlePlayFeatured = useCallback(() => {
    if (featuredFirstVideo && featuredPlaylist) {
      navigation.push('Watch', {
        videoId: featuredFirstVideo.id,
        playlistId: featuredPlaylist.id,
      })
    } else if (featuredPlaylist) {
      navigation.push('ChildPlaylistDetail', {
        playlistId: featuredPlaylist.id,
        playlistName: featuredPlaylist.name,
      })
    } else {
      Alert.alert(
        'Aucune playlist',
        'Aucune vidéo validée disponible pour le moment. Un parent peut créer une playlist depuis son espace.',
      )
    }
  }, [featuredFirstVideo, featuredPlaylist, navigation])

  const handleOpenPlaylist = useCallback(
    (id: string, name: string) => {
      navigation.push('ChildPlaylistDetail', { playlistId: id, playlistName: name })
    },
    [navigation],
  )

  const handlePlayVideo = useCallback(
    (videoId: string, playlistId?: string, fallbackVideo?: VideoSummary) => {
      navigation.push('Watch', { videoId, playlistId, fallbackVideo })
    },
    [navigation],
  )

  const handleTimerExpire = useCallback(() => {
    if (!session) return
    void sendLocalScreenTimeNotification(session.displayName)
    if (auth?.token && session.profileId) {
      void api.users.notifySessionExpired(auth.token, session.profileId).catch(() => {})
    }
    Alert.alert('Temps écoulé', `La session de ${session.displayName} est terminée pour aujourd'hui.`, [
      {
        text: 'OK',
        onPress: () => {
          void childCtx?.clear()
          navigation.navigate('ProfileSelector')
        },
      },
    ])
  }, [session, auth?.token, childCtx, navigation])

  const renderFavoritesModal = () => (
    <Modal visible={showFavorites} transparent animationType="fade" onRequestClose={() => setShowFavorites(false)}>
      <TouchableOpacity style={styles.favBackdrop} activeOpacity={1} onPress={() => setShowFavorites(false)} />
      <View style={styles.favSheet}>
        <View style={styles.favHandle} />
        <IconText icon={Heart} fill gap={8} style={styles.favTitle} containerStyle={{ justifyContent: 'flex-start', marginBottom: 12 }}>Mes favoris</IconText>
        {favoritesLoading ? (
          <ActivityIndicator style={{ marginVertical: 24 }} color="#1c90d8" />
        ) : favorites.length === 0 ? (
          <Text style={styles.favEmpty}>Aucune vidéo favorite pour le moment.</Text>
        ) : (
          <FlatList
            data={favorites}
            keyExtractor={(f) => f.id}
            renderItem={({ item: fav, index }) => (
              <TvFocusable
                style={styles.favRow}
                hasTVPreferredFocus={isTV && index === 0}
                onPress={() => {
                  setShowFavorites(false)
                  navigation.push('Watch', { videoId: fav.video.id, fallbackVideo: fav.video })
                }}
              >
                <Play size={16} color="#1c90d8" fill="#1c90d8" />
                <Text style={styles.favRowTitle} numberOfLines={2}>{fav.video.title}</Text>
              </TvFocusable>
            )}
          />
        )}
        <TvFocusable
          style={styles.favCloseBtn}
          hasTVPreferredFocus={isTV && favorites.length === 0}
          onPress={() => setShowFavorites(false)}
        >
          <Text style={styles.favCloseText}>Fermer</Text>
        </TvFocusable>
      </View>
    </Modal>
  )

  // ── TV MODE DISPLAY ──
  if (isTV) {
    return (
      <TvHomeView
        playlists={playlists}
        inProgress={inProgress}
        approvedVideos={approvedVideos}
        favorites={favorites}
        history={history}
        loading={loading}
        loadError={loadError}
        session={session ?? null}
        onRetry={() => {
          setLoading(true)
          void loadPlaylists(true)
        }}
        onOpenPlaylist={handleOpenPlaylist}
        onPlayVideo={handlePlayVideo}
        onOpenProfiles={() => navigation.navigate('ProfileSelector')}
        onOpenParent={() => navigation.navigate('ProfileSelector', { unlockParent: true })}
        onTimerExpire={handleTimerExpire}
      />
    )
  }

  // ── MOBILE PHONE & TABLET DISPLAY ──
  return (
    <View style={styles.mobileContainer}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Logo size="sm" dark={false} />
            <View style={styles.mobileNavTabs}>
              <View style={[styles.mobileNavTab, styles.mobileNavTabActive]}>
                <Text style={styles.mobileNavTabTextActive}>Accueil</Text>
              </View>
              <TouchableOpacity
                onPress={() => navigation.navigate('ProfileSelector')}
                style={styles.mobileNavTab}
              >
                <Text style={styles.mobileNavTabText}>Profils</Text>
              </TouchableOpacity>
              {session ? (
                <TouchableOpacity
                  onPress={openFavorites}
                  style={styles.mobileNavTab}
                  accessibilityLabel="Favoris"
                >
                  <Heart size={20} color="#f43f5e" strokeWidth={2.25} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          <View style={styles.headerRight}>
            {session ? (
              <ChildCountdownTimer
                sessionLimitMin={session.sessionLimitMin}
                dailyLimitMin={session.dailyLimitMin}
                activatedAt={session.activatedAt}
                onExpire={handleTimerExpire}
              />
            ) : null}

            <TouchableOpacity
              onPress={() => navigation.navigate('ProfileSelector', { unlockParent: true })}
              style={styles.parentBtn}
              activeOpacity={0.8}
            >
              <IconText icon={Lock} gap={6} style={styles.parentBtnText}>Parent</IconText>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32, paddingHorizontal: 16 }}>
          <View style={styles.heroBanner}>
            <Text style={styles.heroTitle} numberOfLines={2}>
              {featuredTitle}
            </Text>
            <Text style={styles.heroDesc} numberOfLines={3}>
              {featuredDesc}
            </Text>

            {featuredPlaylist ? (
              <View style={styles.heroActions}>
                <TouchableOpacity
                  style={styles.heroPlayBtn}
                  activeOpacity={0.85}
                  onPress={handlePlayFeatured}
                >
                  <IconText icon={Play} fill gap={8} style={styles.heroPlayBtnText}>Lire la vidéo</IconText>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Playlists pour Enfants</Text>
          </View>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color="#1c90d8" />
              <Text style={styles.loadingText}>Chargement des vidéos…</Text>
            </View>
          ) : loadError ? (
            <View style={styles.center}>
              <Text style={styles.errorText}>{loadError}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={() => { setLoading(true); void loadPlaylists() }}>
                <Text style={styles.retryBtnText}>Réessayer</Text>
              </TouchableOpacity>
            </View>
          ) : playlists.length > 0 ? (
            <FlatList
              data={playlists}
              keyExtractor={(pl) => pl.id}
              numColumns={2}
              scrollEnabled={false}
              contentContainerStyle={styles.list}
              columnWrapperStyle={styles.row}
              renderItem={({ item: pl, index }) => {
                const firstThumb = pl.playlistVideos?.[0]?.video?.thumbnailUrl
                const cardBg = CARD_PALETTE[index % CARD_PALETTE.length]

                return (
                  <TouchableOpacity
                    style={styles.card}
                    activeOpacity={0.85}
                    onPress={() => handleOpenPlaylist(pl.id, pl.name)}
                  >
                    <View style={[styles.cardThumb, { backgroundColor: cardBg }]}>
                      {firstThumb ? (
                        <OptimizedImage uri={firstThumb} style={styles.cardImg} recyclingKey={pl.id} />
                      ) : null}
                      <View style={styles.cardPlayBadge}>
                        <Play size={20} color="#ffffff" fill="#ffffff" style={{ marginLeft: 2 }} />
                      </View>
                    </View>
                    <View style={styles.cardBody}>
                      <Text style={styles.cardTitle} numberOfLines={2}>{pl.name}</Text>
                    </View>
                  </TouchableOpacity>
                )
              }}
            />
          ) : (
            <View style={styles.center}>
              <Clapperboard size={40} color="#94a3b8" strokeWidth={1.5} style={{ marginBottom: 10 }} />
              <Text style={styles.emptyTitle}>Aucune playlist approuvée</Text>
              <Text style={styles.emptySub}>
                Demande à un parent d&apos;ajouter et de valider des vidéos depuis son espace.
              </Text>
            </View>
          )}
        </ScrollView>

        {renderFavoritesModal()}
      </SafeAreaView>
    </View>
  )
}

const styles = StyleSheet.create({
  mobileContainer: { flex: 1, backgroundColor: '#ffffff' },
  safe: { flex: 1, backgroundColor: '#ffffff' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
    backgroundColor: '#ffffff',
  },
  mobileNavTabs: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 6 },
  mobileNavTab: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  mobileNavTabActive: { backgroundColor: '#0284c7' },
  mobileNavTabTextActive: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
  mobileNavTabText: { color: '#000000', fontWeight: '700', fontSize: 13 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  parentBtn: {
    backgroundColor: '#1c90d8',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  parentBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 12 },
  heroBanner: {
    backgroundColor: '#162d4a',
    borderRadius: 16,
    padding: 20,
    marginTop: 14,
    marginBottom: 20,
  },
  heroTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '900',
    marginBottom: 8,
  },
  heroDesc: {
    color: '#cbd5e1',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 16,
  },
  heroActions: { flexDirection: 'row' },
  heroPlayBtn: {
    backgroundColor: '#fbbf24',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
  },
  heroPlayBtnText: {
    color: '#000000',
    fontWeight: '800',
    fontSize: 14,
  },
  sectionHeader: { marginBottom: 12, marginTop: 8 },
  sectionTitle: {
    color: '#000000',
    fontSize: 18,
    fontWeight: '800',
  },
  list: { paddingBottom: 16 },
  row: { justifyContent: 'space-between', marginBottom: 16 },
  card: { width: '48%' },
  cardThumb: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  cardImg: { width: '100%', height: '100%' },
  cardPlayBadge: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: { marginTop: 6 },
  cardTitle: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '700',
  },
  center: { padding: 32, alignItems: 'center', justifyContent: 'center' },
  loadingText: { color: '#000000', fontWeight: '700', marginTop: 10 },
  errorText: { color: '#b91c1c', fontSize: 13, fontWeight: '600', textAlign: 'center', marginBottom: 12 },
  retryBtn: { backgroundColor: '#1c90d8', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, minHeight: 42, justifyContent: 'center' },
  retryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 4, textAlign: 'center' },
  emptySub: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 19 },
  favBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  favSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingBottom: 28, maxHeight: '70%' },
  favHandle: { width: 40, height: 4, backgroundColor: '#e5e7eb', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 12 },
  favTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  favEmpty: { fontSize: 14, color: '#64748b', textAlign: 'center', paddingVertical: 24 },
  favRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 8, borderRadius: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  favRowTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: '#0f172a' },
  favCloseBtn: { marginTop: 12, backgroundColor: '#f1f5f9', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  favCloseText: { fontSize: 14, fontWeight: '700', color: '#334155' },
})
