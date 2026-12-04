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
        <Text style={styles.title}>Playlists</Text>
        <Text style={styles.count}>{playlists.length} playlist{playlists.length !== 1 ? 's' : ''}</Text>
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
          <Text style={styles.emptyHint}>Créez des playlists depuis l&apos;interface web.</Text>
        </View>
      ) : (
        <FlatList
          data={playlists}
          keyExtractor={pl => pl.id}
          contentContainerStyle={styles.list}
          renderItem={({ item: pl }) => (
            <TouchableOpacity
              style={styles.card}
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
                  {' · '}{pl.visibility === 'PUBLIC' ? 'Publique' : pl.visibility === 'SHARED' ? 'Partagée' : 'Privée'}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { paddingHorizontal: 22, paddingTop: 20, paddingBottom: 6 },
  title: { fontSize: 25, fontWeight: '800', color: '#171a2b', letterSpacing: -0.5 },
  count: { fontSize: 13, color: '#9ca3af', marginTop: 2 },
  list: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 24, gap: 11 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 18, padding: 15, borderWidth: 1, borderColor: '#eceef5', shadowColor: '#22264a', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  icon: { width: 48, height: 48, backgroundColor: '#f0f8fd', borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  info: { flex: 1 },
  name: { fontSize: 14, fontWeight: '700', color: '#111827' },
  desc: { fontSize: 12, color: '#6b7280', marginTop: 1 },
  meta: { fontSize: 12, color: '#9ca3af', marginTop: 3 },
  chevron: { fontSize: 22, color: '#d1d5db', marginLeft: 4 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyText: { fontSize: 15, color: '#9ca3af' },
  emptyHint: { fontSize: 13, color: '#d1d5db', marginTop: 6, textAlign: 'center' },
  errorText: { fontSize: 14, color: '#b91c1c', textAlign: 'center', marginBottom: 12 },
  retryBtn: { backgroundColor: '#1c90d8', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  retryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
})
