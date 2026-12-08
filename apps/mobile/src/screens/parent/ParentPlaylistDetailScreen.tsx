import React, { useCallback, useContext, useState } from 'react'
import {
  ActivityIndicator, Alert, FlatList, StyleSheet, Text, View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { api, PlaylistDetail, PlaylistVideo } from '../../api'
import { prefetchImages } from '../../components/OptimizedImage'
import { TvFocusable } from '../../components/TvFocusable'
import { TV_THEME } from '../../utils/tv'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { getAuthErrorMessage } from '../../utils/authError'
import {
  getCategoryBadge,
  getLanguageBadge,
  unpackPlaylistDescription,
} from '../../utils/playlistCategory'

type Props = NativeStackScreenProps<RootStackParamList, 'ParentPlaylistDetail'>

function fmtDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function ParentPlaylistDetailScreen({ route, navigation }: Props) {
  const { playlistId, playlistName } = route.params
  const auth = useContext(AuthContext)
  const [detail, setDetail] = useState<PlaylistDetail | null>(null)
  const [videos, setVideos] = useState<PlaylistVideo[]>([])
  const [totalVideos, setTotalVideos] = useState(0)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [duplicating, setDuplicating] = useState(false)

  const loadDetail = useCallback(() => {
    if (!auth?.token) return
    setError('')
    Promise.all([
      api.playlists.getById(auth.token, playlistId, { page: 1, limit: 1 }),
      api.playlists.getVideos(auth.token, playlistId, { page: 1, limit: 24 }),
    ])
      .then(([pl, vPage]) => {
        setDetail(pl)
        setVideos(vPage.items)
        setTotalVideos(vPage.total)
        setPage(vPage.page)
        setPages(vPage.pages)
        prefetchImages(vPage.items.map(pv => pv.video.thumbnailUrl), 10)
      })
      .catch(err => setError(getAuthErrorMessage(err, 'Impossible de charger la playlist.')))
      .finally(() => setLoading(false))
  }, [auth?.token, playlistId])

  useFocusEffect(
    useCallback(() => {
      loadDetail()
    }, [loadDetail]),
  )

  const handleDuplicate = async () => {
    if (!auth?.token || duplicating) return
    setDuplicating(true)
    try {
      const copy = await api.playlists.duplicate(auth.token, playlistId)
      navigation.replace('ParentPlaylistDetail', { playlistId: copy.id, playlistName: copy.name })
    } catch (e) {
      Alert.alert('Erreur', getAuthErrorMessage(e, 'Impossible de dupliquer cette playlist.'))
    } finally {
      setDuplicating(false)
    }
  }

  const handleRemoveVideo = (videoId: string, title: string) => {
    Alert.alert(
      'Retirer la vidéo',
      `Retirer « ${title} » de cette playlist ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Retirer',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              if (!auth?.token) return
              try {
                await api.playlists.removeVideo(auth.token, playlistId, videoId)
                setVideos(prev => prev.filter(pv => pv.video.id !== videoId))
                setTotalVideos(t => Math.max(0, t - 1))
              } catch (e) {
                Alert.alert('Erreur', getAuthErrorMessage(e, 'Impossible de retirer cette vidéo.'))
              }
            })()
          },
        },
      ],
    )
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1c90d8" />
      </View>
    )
  }

  const hasMore = page < pages
  const visibleVideos = videos

  const { category, cleanDescription } = unpackPlaylistDescription(detail?.description, detail?.name ?? playlistName)
  const categoryBadge = getCategoryBadge(category)
  const primaryLang = detail?.languages?.[0] ? getLanguageBadge(detail.languages[0]) : null

  const handleLoadMore = () => {
    if (!hasMore || loadingMore || !auth?.token) return
    setLoadingMore(true)
    api.playlists.getVideos(auth.token, playlistId, { page: page + 1, limit: 24 })
      .then(vPage => {
        setVideos(prev => [...prev, ...vPage.items.filter(item => !prev.some(p => p.video.id === item.video.id))])
        setPage(vPage.page)
        setPages(vPage.pages)
        prefetchImages(vPage.items.map(pv => pv.video.thumbnailUrl), 10)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <View style={styles.meta}>
        <View style={styles.metaTextWrap}>
          <Text style={styles.title} numberOfLines={1}>{detail?.name ?? playlistName}</Text>
          <View style={styles.badgesRow}>
            <View style={styles.catBadge}>
              <Text style={styles.catBadgeText}>{categoryBadge.emoji} {categoryBadge.label}</Text>
            </View>
            {primaryLang ? (
              <View style={styles.langBadge}>
                <Text style={styles.langBadgeText}>{primaryLang.flag} {primaryLang.label}</Text>
              </View>
            ) : null}
          </View>
          {cleanDescription ? (
            <Text style={styles.subtitle} numberOfLines={2}>{cleanDescription}</Text>
          ) : null}
          <Text style={styles.count}>{totalVideos} vidéo{totalVideos !== 1 ? 's' : ''}</Text>
        </View>
        <View style={styles.actionsRow}>
          <TvFocusable
            style={styles.actionBtn}
            focusColor={TV_THEME.brandBlue}
            onPress={() => navigation.navigate('ParentPlaylistEdit', { playlistId, playlistName: detail?.name ?? playlistName })}
            activeOpacity={0.8}
          >
            <Text style={styles.actionBtnText}>✏️ Modifier</Text>
          </TvFocusable>
          <TvFocusable
            style={styles.actionBtn}
            focusColor={TV_THEME.brandBlue}
            onPress={handleDuplicate}
            disabled={duplicating}
            activeOpacity={0.8}
          >
            <Text style={styles.actionBtnText}>{duplicating ? '…' : '📋 Dupliquer'}</Text>
          </TvFocusable>
        </View>
      </View>

      {error ? (
        <View style={styles.empty}>
          <Text style={styles.errorText}>{error}</Text>
          <TvFocusable style={styles.retryBtn} focusColor={TV_THEME.gold} onPress={() => { setLoading(true); loadDetail() }}>
            <Text style={styles.retryBtnText}>Réessayer</Text>
          </TvFocusable>
        </View>
      ) : videos.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Cette playlist est vide.</Text>
          <Text style={styles.emptyHint}>Ajoutez des vidéos depuis l&apos;onglet Vidéos.</Text>
        </View>
      ) : (
        <FlatList
          data={visibleVideos}
          keyExtractor={pv => pv.id}
          contentContainerStyle={styles.list}
          numColumns={2}
          columnWrapperStyle={styles.row}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={false}
          ListFooterComponent={loadingMore || hasMore ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator size="small" color="#1c90d8" />
            </View>
          ) : totalVideos > 8 ? (
            <View style={styles.footerLoader}>
              <Text style={styles.endListText}>Toutes les {totalVideos} vidéos sont affichées</Text>
            </View>
          ) : undefined}
          renderItem={({ item: pv, index }) => (
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.thumb}>
                  <Text style={styles.thumbNum}>{index + 1}</Text>
                </View>
                <TvFocusable
                  onPress={() => handleRemoveVideo(pv.video.id, pv.video.title)}
                  focusColor={TV_THEME.danger}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={styles.removeBtn}
                  accessibilityLabel={`Retirer ${pv.video.title}`}
                >
                  <Text style={styles.removeBtnText}>✕</Text>
                </TvFocusable>
              </View>
              <View style={styles.info}>
                <Text style={styles.videoTitle} numberOfLines={2}>{pv.video.title}</Text>
                <Text style={styles.videoMeta}>
                  {pv.video.ageRating}
                  {pv.video.durationSec ? ` · ${fmtDuration(pv.video.durationSec)}` : ''}
                  {pv.video.language ? ` · ${pv.video.language.toUpperCase()}` : ''}
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  meta: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', gap: 10 },
  metaTextWrap: { gap: 4 },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  catBadge: { backgroundColor: '#eef2ff', borderWidth: 1, borderColor: '#e0e7ff', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  catBadgeText: { fontSize: 11, fontWeight: '700', color: '#4338ca' },
  langBadge: { backgroundColor: '#f1f5f9', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  langBadgeText: { fontSize: 11, fontWeight: '600', color: '#334155' },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 13, color: '#6b7280' },
  count: { fontSize: 12, color: '#9ca3af', marginTop: 2 },
  actionsRow: { flexDirection: 'row', gap: 8 },
  actionBtn: {
    flex: 1,
    minHeight: 40,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  actionBtnText: { fontSize: 13, fontWeight: '700', color: '#0369a1' },
  list: { padding: 16 },
  row: { gap: 10, marginBottom: 10 },
  card: { flex: 1, minHeight: 112, justifyContent: 'flex-start', alignItems: 'flex-start', backgroundColor: '#fff', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#e2e8f0', shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, elevation: 1 },
  cardTop: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  thumb: { width: 44, height: 32, backgroundColor: '#e0f2fe', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  thumbNum: { fontSize: 14, fontWeight: '700', color: '#1c90d8' },
  removeBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#fef2f2', alignItems: 'center', justifyContent: 'center' },
  removeBtnText: { fontSize: 12, fontWeight: '800', color: '#dc2626' },
  info: { flex: 1 },
  videoTitle: { fontSize: 13, fontWeight: '600', color: '#111827' },
  videoMeta: { fontSize: 11, color: '#9ca3af', marginTop: 3 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyText: { fontSize: 15, fontWeight: '700', color: '#475569' },
  emptyHint: { fontSize: 13, color: '#94a3b8', marginTop: 4, textAlign: 'center' },
  errorText: { fontSize: 14, color: '#b91c1c', textAlign: 'center', marginBottom: 12 },
  retryBtn: { backgroundColor: '#1c90d8', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10 },
  retryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  footerLoader: { paddingVertical: 18, alignItems: 'center', justifyContent: 'center' },
  endListText: { fontSize: 12, color: '#9ca3af', fontWeight: '500' },
})
