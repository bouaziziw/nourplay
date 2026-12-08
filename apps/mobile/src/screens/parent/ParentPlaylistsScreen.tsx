import React, { useCallback, useContext, useMemo, useState } from 'react'
import {
  View, Text, StyleSheet, FlatList, ActivityIndicator, ScrollView,
} from 'react-native'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { api, PlaylistSummary } from '../../api'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { TvFocusable } from '../../components/TvFocusable'
import { TvTextInput } from '../../components/TvTextInput'
import { TV_THEME } from '../../utils/tv'
import { getAuthErrorMessage } from '../../utils/authError'
import {
  getCategoryBadge,
  getLanguageBadge,
  PLAYLIST_CATEGORIES,
  unpackPlaylistDescription,
} from '../../utils/playlistCategory'

type Nav = NativeStackNavigationProp<RootStackParamList>

export default function ParentPlaylistsScreen() {
  const auth = useContext(AuthContext)
  const navigation = useNavigation<Nav>()
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('ALL')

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

  const filteredPlaylists = useMemo(() => {
    return playlists.filter(pl => {
      const { category, cleanDescription } = unpackPlaylistDescription(pl.description, pl.name)
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase()
        if (!pl.name.toLowerCase().includes(q) && !cleanDescription.toLowerCase().includes(q)) {
          return false
        }
      }
      if (selectedCategory !== 'ALL' && category !== selectedCategory) {
        return false
      }
      return true
    })
  }, [playlists, searchQuery, selectedCategory])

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
        <TvFocusable
          accessibilityRole="button"
          accessibilityLabel="Nouvelle playlist"
          onPress={() => navigation.navigate('ParentPlaylistEdit')}
          focusColor={TV_THEME.focusAccent}
          style={styles.createBtn}
          activeOpacity={0.85}
        >
          <Text style={styles.createBtnText}>+ Nouvelle</Text>
        </TvFocusable>
      </View>

      {playlists.length > 0 && !loadError ? (
        <View style={styles.filtersSection}>
          <View style={styles.searchBox}>
            <TvTextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Rechercher par nom, mot-clé, thème..."
              placeholderTextColor="#9ca3af"
              focusColor={TV_THEME.brandBlue}
            />
            {searchQuery ? (
              <TvFocusable onPress={() => setSearchQuery('')} focusColor={TV_THEME.focusAccent} style={styles.clearSearchBtn}>
                <Text style={styles.clearSearchText}>✕</Text>
              </TvFocusable>
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catFilterRow}>
            <TvFocusable
              focusColor={TV_THEME.focusAccent}
              style={[styles.catFilterChip, selectedCategory === 'ALL' && styles.catFilterChipActive]}
              onPress={() => setSelectedCategory('ALL')}
            >
              <Text style={[styles.catFilterText, selectedCategory === 'ALL' && styles.catFilterTextActive]}>
                ⭐ Toutes
              </Text>
            </TvFocusable>
            {PLAYLIST_CATEGORIES.map(cat => {
              const active = selectedCategory === cat.id
              return (
                <TvFocusable
                  key={cat.id}
                  focusColor={TV_THEME.focusAccent}
                  style={[styles.catFilterChip, active && styles.catFilterChipActive]}
                  onPress={() => setSelectedCategory(cat.id)}
                >
                  <Text style={[styles.catFilterText, active && styles.catFilterTextActive]}>
                    {cat.emoji} {cat.label}
                  </Text>
                </TvFocusable>
              )
            })}
          </ScrollView>
        </View>
      ) : null}

      {loadError ? (
        <View style={styles.empty}>
          <Text style={styles.errorText}>{loadError}</Text>
          <TvFocusable style={styles.retryBtn} focusColor={TV_THEME.gold} onPress={() => { setLoading(true); loadPlaylists() }}>
            <Text style={styles.retryBtnText}>Réessayer</Text>
          </TvFocusable>
        </View>
      ) : playlists.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Aucune playlist.</Text>
          <Text style={styles.emptyHint}>Créez une playlist pour organiser les vidéos de vos enfants.</Text>
          <TvFocusable
            style={styles.emptyCreateBtn}
            focusColor={TV_THEME.gold}
            onPress={() => navigation.navigate('ParentPlaylistEdit')}
            activeOpacity={0.85}
          >
            <Text style={styles.emptyCreateBtnText}>+ Créer une playlist</Text>
          </TvFocusable>
        </View>
      ) : filteredPlaylists.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Aucune playlist ne correspond à ces critères</Text>
          <TvFocusable
            style={styles.retryBtn}
            focusColor={TV_THEME.focusAccent}
            onPress={() => { setSearchQuery(''); setSelectedCategory('ALL') }}
          >
            <Text style={styles.retryBtnText}>Effacer les filtres</Text>
          </TvFocusable>
        </View>
      ) : (
        <FlatList
          data={filteredPlaylists}
          keyExtractor={pl => pl.id}
          contentContainerStyle={styles.list}
          removeClippedSubviews={false}
          renderItem={({ item: pl }) => {
            const { category, cleanDescription } = unpackPlaylistDescription(pl.description, pl.name)
            const catBadge = getCategoryBadge(category)
            const langBadge = pl.languages?.[0] ? getLanguageBadge(pl.languages[0]) : null
            const visLabel = pl.visibility === 'PUBLIC' || pl.visibility === 'SHARED_LINK'
              ? 'Lien public'
              : pl.visibility === 'SHARED' || pl.visibility === 'SHARED_USERS'
                ? 'Partagée'
                : 'Privée'

            return (
              <View style={styles.card}>
                <TvFocusable
                  style={styles.cardMain}
                  focusColor={TV_THEME.focusAccent}
                  activeOpacity={0.7}
                  onPress={() => navigation.navigate('ParentPlaylistDetail', { playlistId: pl.id, playlistName: pl.name })}
                >
                  <View style={styles.icon}>
                    <Text style={{ fontSize: 22 }}>{catBadge.emoji}</Text>
                  </View>
                  <View style={styles.info}>
                    <Text style={styles.name} numberOfLines={1}>{pl.name}</Text>
                    {cleanDescription ? (
                      <Text style={styles.desc} numberOfLines={1}>{cleanDescription}</Text>
                    ) : null}
                    <Text style={styles.meta}>
                      {pl._count.playlistVideos} vidéo{pl._count.playlistVideos !== 1 ? 's' : ''}
                      {' · '}{visLabel}
                      {langBadge ? ` · ${langBadge.flag} ${langBadge.label}` : ''}
                    </Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </TvFocusable>
                <TvFocusable
                  accessibilityRole="button"
                  accessibilityLabel={`Modifier ${pl.name}`}
                  onPress={() => navigation.navigate('ParentPlaylistEdit', { playlistId: pl.id, playlistName: pl.name })}
                  focusColor={TV_THEME.focusAccent}
                  style={styles.editIconBtn}
                  activeOpacity={0.75}
                >
                  <Text style={styles.editIconText}>✏️</Text>
                </TvFocusable>
              </View>
            )
          }}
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
  createBtn: { backgroundColor: '#4f46e5', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 42, justifyContent: 'center' },
  createBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  filtersSection: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6, gap: 8 },
  searchBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 12, backgroundColor: '#f8fafc', paddingHorizontal: 12, height: 40 },
  searchInput: { flex: 1, fontSize: 13, color: '#0f172a' },
  clearSearchBtn: { paddingLeft: 8, paddingVertical: 4 },
  clearSearchText: { fontSize: 13, color: '#64748b', fontWeight: '700' },
  catFilterRow: { gap: 8, paddingVertical: 2 },
  catFilterChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  catFilterChipActive: { borderColor: '#4f46e5', backgroundColor: '#eef2ff' },
  catFilterText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  catFilterTextActive: { color: '#4338ca', fontWeight: '700' },
  list: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24, gap: 11 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 18, padding: 12, borderWidth: 1, borderColor: '#e2e8f0', shadowColor: '#22264a', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2, gap: 8 },
  cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  editIconBtn: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  editIconText: { fontSize: 16 },
  icon: { width: 48, height: 48, backgroundColor: '#eef2ff', borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  info: { flex: 1 },
  name: { fontSize: 14, fontWeight: '700', color: '#111827' },
  desc: { fontSize: 12, color: '#6b7280', marginTop: 1 },
  meta: { fontSize: 12, color: '#9ca3af', marginTop: 3 },
  chevron: { fontSize: 22, color: '#d1d5db', marginLeft: 4 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
  emptyText: { fontSize: 16, fontWeight: '700', color: '#334155', textAlign: 'center' },
  emptyHint: { fontSize: 13, color: '#64748b', marginTop: 2, textAlign: 'center' },
  emptyCreateBtn: { marginTop: 8, backgroundColor: '#4f46e5', borderRadius: 12, paddingHorizontal: 20, paddingVertical: 12, minHeight: 44, justifyContent: 'center' },
  emptyCreateBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  errorText: { fontSize: 14, color: '#b91c1c', textAlign: 'center', marginBottom: 12 },
  retryBtn: { backgroundColor: '#1c90d8', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  retryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
})
