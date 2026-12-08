import React, { useContext, useEffect, useRef, useState } from 'react'
import {
  Modal, View, Text, StyleSheet, TouchableOpacity,
  FlatList, ActivityIndicator,
} from 'react-native'
import { AuthContext } from '../hooks/useAuth'
import { api, ApiError, PlaylistSummary } from '../api'
import { TvFocusable } from './TvFocusable'
import { TV_THEME, useIsTV } from '../utils/tv'

interface Props {
  visible: boolean
  videoId: string
  videoTitle: string
  onClose: () => void
  onAdded: () => void
}

export function PlaylistPickerModal({ visible, videoId, videoTitle, onClose, onAdded }: Props) {
  const auth = useContext(AuthContext)
  const isTV = useIsTV()
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [adding, setAdding] = useState<string | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!visible || !auth?.token) return
    setAdded(null)
    setError('')
    setLoading(true)
    api.playlists.list(auth.token)
      .then((res) => setPlaylists(Array.isArray(res) ? res : []))
      .catch(() => setError('Impossible de charger les playlists.'))
      .finally(() => setLoading(false))
  }, [visible, auth?.token])

  const handleAdd = async (playlistId: string) => {
    if (!auth?.token) return
    setAdding(playlistId)
    setError('')
    try {
      await api.playlists.addVideo(auth.token, playlistId, videoId)
      setAdded(playlistId)
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
      closeTimerRef.current = setTimeout(() => { onAdded(); onClose() }, 900)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur lors de l’ajout à la playlist.')
    } finally {
      setAdding(null)
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.handle} />
        <Text style={styles.title}>Ajouter à une playlist</Text>
        <Text style={styles.subtitle} numberOfLines={1}>{videoTitle}</Text>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        {loading ? (
          <ActivityIndicator style={{ marginVertical: 32 }} color="#1c90d8" />
        ) : playlists.length === 0 ? (
          <Text style={styles.empty}>Aucune playlist disponible.</Text>
        ) : (
          <FlatList
            data={playlists}
            keyExtractor={pl => pl.id}
            style={styles.list}
            removeClippedSubviews={false}
            renderItem={({ item: pl, index }) => {
              const isAdded = added === pl.id
              const isAdding = adding === pl.id
              const count = pl._count?.playlistVideos ?? 0
              return (
                <TvFocusable
                  style={[styles.item, isAdded && styles.itemAdded]}
                  focusColor={TV_THEME.brandBlue}
                  hasTVPreferredFocus={isTV && index === 0}
                  onPress={() => { void handleAdd(pl.id) }}
                  disabled={!!adding || !!added}
                  activeOpacity={0.7}
                >
                  <View style={styles.itemIcon}>
                    <Text>📋</Text>
                  </View>
                  <View style={styles.itemInfo}>
                    <Text style={styles.itemName} numberOfLines={1}>{pl.name}</Text>
                    <Text style={styles.itemCount}>
                      {count} vidéo{count !== 1 ? 's' : ''}
                    </Text>
                  </View>
                  <Text style={[styles.itemStatus, isAdded && styles.itemStatusAdded]}>
                    {isAdded ? '✓ Ajoutée' : isAdding ? '…' : ''}
                  </Text>
                </TvFocusable>
              )
            }}
          />
        )}

        <TvFocusable
          style={styles.closeBtn}
          focusColor={TV_THEME.brandBlue}
          hasTVPreferredFocus={isTV && playlists.length === 0}
          onPress={onClose}
        >
          <Text style={styles.closeBtnText}>Fermer</Text>
        </TvFocusable>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 24, maxHeight: '65%' },
  handle: { width: 40, height: 4, backgroundColor: '#e5e7eb', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 16 },
  title: { fontSize: 16, fontWeight: '700', color: '#111827', paddingHorizontal: 20 },
  subtitle: { fontSize: 13, color: '#9ca3af', paddingHorizontal: 20, marginTop: 4, marginBottom: 12 },
  errorText: { fontSize: 12, color: '#dc2626', paddingHorizontal: 20, marginBottom: 8, fontWeight: '600' },
  empty: { fontSize: 14, color: '#9ca3af', textAlign: 'center', paddingVertical: 24 },
  list: { paddingHorizontal: 16 },
  item: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 8, borderRadius: 12 },
  itemAdded: { backgroundColor: '#f0fdf4' },
  itemIcon: { width: 36, height: 36, backgroundColor: '#f0f8fd', borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 14, fontWeight: '600', color: '#111827' },
  itemCount: { fontSize: 12, color: '#9ca3af', marginTop: 1 },
  itemStatus: { fontSize: 12, color: '#9ca3af' },
  itemStatusAdded: { color: '#16a34a', fontWeight: '600' },
  closeBtn: { marginHorizontal: 16, marginTop: 10, backgroundColor: '#f3f4f6', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  closeBtnText: { fontSize: 14, fontWeight: '600', color: '#374151' },
})
