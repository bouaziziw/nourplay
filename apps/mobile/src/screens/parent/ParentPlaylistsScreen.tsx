import React, { useCallback, useContext, useState } from 'react'
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator,
} from 'react-native'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { api, PlaylistSummary } from '../../api'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { getAuthErrorMessage } from '../../utils/authError'

type Nav = NativeStackNavigationProp<RootStackParamList>

export default function ParentPlaylistsScreen() {
  const auth = useContext(AuthContext)
  const navigation = useNavigation<Nav>()
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const loadPlaylists = useCallback(() => {
    if (!auth?.token) return
    setLoadError('')
    api.playlists.list(auth.token)
      .then(setPlaylists)
      .catch(err => setLoadError(getAuthErrorMessage(err, 'Impossible de charger les playlists.')))
      .finally(() => setLoading(false))
  }, [auth?.token])

  useFocusEffect(
    useCallback(() => {
      loadPlaylists()
    }, [loadPlaylists]),
  )

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1c90d8" />
      </View>
    )
  }

  return (
    <View style={styles.safe}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Playlists</Text>
          <Text style={styles.count}>{playlists.length} playlist{playlists.length !== 1 ? 's' : ''}</Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Nouvelle playlist"
          onPress={() => navigation.navigate('ParentPlaylistEdit')}
          style={styles.createBtn}
          activeOpacity={0.85}
        >
          <Text style={styles.createBtnText}>+ Nouvelle</Text>
        </TouchableOpacity>
      </View>

      {loadError ? (
        <View style={styles.empty}>
          <Text style={styles.errorText}>{loadError}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => { setLoading(true); loadPlaylists() }}>
            <Text style={styles.retryBtnText}>Réessayer</Text>
          </TouchableOpacity>
        </View>
      ) : playlists.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Aucune playlist.</Text>
          <Text style={styles.emptyHint}>Créez une playlist pour organiser les vidéos de vos enfants.</Text>
          <TouchableOpacity
            style={styles.emptyCreateBtn}
            onPress={() => navigation.navigate('ParentPlaylistEdit')}
            activeOpacity={0.85}
          >
            <Text style={styles.emptyCreateBtnText}>+ Créer une playlist</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={playlists}
          keyExtractor={pl => pl.id}
          contentContainerStyle={styles.list}
          renderItem={({ item: pl }) => (
            <View style={styles.card}>
              <TouchableOpacity
                style={styles.cardMain}
                activeOpacity={0.7}
                onPress={() => navigation.navigate('ParentPlaylistDetail', { playlistId: pl.id, playlistName: pl.name })}
              >
                <View style={styles.icon}>
                  <Text style={{ fontSize: 22 }}>📋</Text>
                </View>
                <View style={styles.info}>
                  <Text style={styles.name} numberOfLines={1}>{pl.name}</Text>
                  {pl.description ? (
                    <Text style={styles.desc} numberOfLines={1}>{pl.description}</Text>
                  ) : null}
                  <Text style={styles.meta}>
                    {pl._count.playlistVideos} vidéo{pl._count.playlistVideos !== 1 ? 's' : ''}
                    {' · '}{pl.visibility === 'PUBLIC' || pl.visibility === 'SHARED_LINK' ? 'Lien public' : pl.visibility === 'SHARED' || pl.visibility === 'SHARED_USERS' ? 'Partagée' : 'Privée'}
                  </Text>
                </View>
                <Text style={styles.chevron}>›</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Modifier ${pl.name}`}
                onPress={() => navigation.navigate('ParentPlaylistEdit', { playlistId: pl.id, playlistName: pl.name })}
                style={styles.editIconBtn}
                activeOpacity={0.75}
              >
                <Text style={styles.editIconText}>✏️</Text>
              </TouchableOpacity>
            </View>
          )}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 24, fontWeight: '800', color: '#171a2b', letterSpacing: -0.5 },
  count: { fontSize: 13, color: '#64748b', marginTop: 2 },
  createBtn: { backgroundColor: '#1c90d8', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 42, justifyContent: 'center' },
  createBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  list: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24, gap: 11 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 18, padding: 12, borderWidth: 1, borderColor: '#e2e8f0', shadowColor: '#22264a', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2, gap: 8 },
  cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  editIconBtn: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  editIconText: { fontSize: 16 },
  icon: { width: 48, height: 48, backgroundColor: '#f0f8fd', borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  info: { flex: 1 },
  name: { fontSize: 14, fontWeight: '700', color: '#111827' },
  desc: { fontSize: 12, color: '#6b7280', marginTop: 1 },
  meta: { fontSize: 12, color: '#9ca3af', marginTop: 3 },
  chevron: { fontSize: 22, color: '#d1d5db', marginLeft: 4 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyText: { fontSize: 16, fontWeight: '700', color: '#334155' },
  emptyHint: { fontSize: 13, color: '#64748b', marginTop: 6, textAlign: 'center' },
  emptyCreateBtn: { marginTop: 18, backgroundColor: '#1c90d8', borderRadius: 12, paddingHorizontal: 20, paddingVertical: 12, minHeight: 44, justifyContent: 'center' },
  emptyCreateBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  errorText: { fontSize: 14, color: '#b91c1c', textAlign: 'center', marginBottom: 12 },
  retryBtn: { backgroundColor: '#1c90d8', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  retryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
})
