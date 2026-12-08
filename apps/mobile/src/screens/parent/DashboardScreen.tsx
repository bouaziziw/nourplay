import React, { useCallback, useContext, useState } from 'react'
import {
  ActivityIndicator, FlatList, StyleSheet, Text,
  View, useWindowDimensions,
} from 'react-native'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { ChildSessionContext } from '../../hooks/useChildSession'
import { PinModal } from '../../components/PinModal'
import { TvFocusable } from '../../components/TvFocusable'
import { TV_THEME } from '../../utils/tv'
import { AccountLimits, api, ProfileSummary } from '../../api'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { computeLayoutMetrics } from '../../utils/responsive'
import { getAuthErrorMessage } from '../../utils/authError'

type Nav = NativeStackNavigationProp<RootStackParamList>

const AGE_LABELS: Record<string, string> = {
  AGE_0_3: '0–3 ans', AGE_4_6: '4–6 ans', AGE_7_9: '7–9 ans',
  AGE_10_12: '10–12 ans', AGE_13_15: '13–15 ans',
}

const AVATAR_COLORS = ['#def0fa', '#fce7f3', '#d1fae5', '#fef3c7', '#e0f2fe', '#c5e4f6']
const AVATAR_TEXT = ['#1c90d8', '#be185d', '#065f46', '#92400e', '#0369a1', '#0e507f']

export default function DashboardScreen() {
  const auth = useContext(AuthContext)
  const childCtx = useContext(ChildSessionContext)
  const navigation = useNavigation<Nav>()
  const { width, height } = useWindowDimensions()
  const metrics = computeLayoutMetrics(width, height)

  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [limits, setLimits] = useState<AccountLimits | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [selected, setSelected] = useState<ProfileSummary | null>(null)

  const loadProfiles = useCallback(() => {
    if (!auth?.token) return
    setLoadError('')
    Promise.all([
      api.users.profiles(auth.token).then(setProfiles),
      api.users.getLimits(auth.token).then(setLimits).catch(() => {}),
    ])
      .catch(err => {
        setLoadError(getAuthErrorMessage(err, 'Impossible de charger les profils.'))
      })
      .finally(() => setLoading(false))
  }, [auth?.token])

  useFocusEffect(
    useCallback(() => {
      loadProfiles()
    }, [loadProfiles]),
  )

  const handlePinSubmit = async (pin: string) => {
    if (!auth?.token || !selected || !childCtx) return
    await api.users.verifyPin(auth.token, selected.id, pin)
    await childCtx.set({
      profileId: selected.id,
      displayName: selected.displayName,
      ageGroup: selected.ageGroup,
      dailyLimitMin: selected.dailyLimitMin,
      sessionLimitMin: selected.sessionLimitMin,
      viewingSchedule: selected.viewingSchedule,
    })
    setSelected(null)
    auth.lockParentMode()
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1c90d8" />
      </View>
    )
  }

  return (
    <View style={styles.safe}>
      <View style={[styles.header, metrics.isCompact && styles.headerCompact]}>
        <View style={styles.headerTextWrap}>
          <Text style={[styles.title, metrics.isCompact && styles.titleCompact]}>Profils enfants</Text>
          <Text style={styles.hint}>
            {limits
              ? `${profiles.length} / ${limits.profiles.max === null ? '∞' : limits.profiles.max} profil${profiles.length > 1 ? 's' : ''} (${limits.planSlug === 'free' ? 'Gratuit' : limits.planSlug})`
              : 'Appuyez pour lancer le mode enfant'}
          </Text>
        </View>
        <TvFocusable
          accessibilityRole="button"
          accessibilityLabel="Nouveau profil"
          onPress={() => navigation.navigate('ParentProfileEdit')}
          focusColor={TV_THEME.focusAccent}
          style={styles.createBtn}
          activeOpacity={0.8}
        >
          <Text style={styles.createBtnText}>+ Nouveau</Text>
        </TvFocusable>
      </View>

      {loadError ? (
        <View style={styles.empty}>
          <Text style={styles.errorText}>{loadError}</Text>
          <TvFocusable style={styles.retryBtn} focusColor={TV_THEME.gold} onPress={() => { setLoading(true); loadProfiles() }}>
            <Text style={styles.retryBtnText}>Réessayer</Text>
          </TvFocusable>
        </View>
      ) : profiles.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Aucun profil créé.</Text>
          <Text style={styles.emptyHint}>Créez un profil enfant pour démarrer.</Text>
          <TvFocusable
            style={styles.emptyCreateBtn}
            focusColor={TV_THEME.gold}
            onPress={() => navigation.navigate('ParentProfileEdit')}
            activeOpacity={0.85}
          >
            <Text style={styles.emptyCreateBtnText}>+ Créer un profil</Text>
          </TvFocusable>
        </View>
      ) : (
        <FlatList
          key={`cols-${metrics.profileColumns}`}
          data={profiles}
          keyExtractor={p => p.id}
          numColumns={metrics.profileColumns}
          removeClippedSubviews={false}
          contentContainerStyle={[styles.grid, metrics.isCompact && styles.gridCompact]}
          columnWrapperStyle={styles.row}
          renderItem={({ item: p, index }) => {
            const bg = AVATAR_COLORS[index % AVATAR_COLORS.length]
            const fg = AVATAR_TEXT[index % AVATAR_TEXT.length]
            return (
              <View style={styles.card}>
                <TvFocusable
                  style={styles.cardMainTap}
                  focusColor={TV_THEME.focusAccent}
                  onPress={() => setSelected(p)}
                  activeOpacity={0.75}
                >
                  <View style={[styles.avatar, { backgroundColor: bg }]}>
                    <Text style={[styles.avatarText, { color: fg }]}>
                      {p.displayName.slice(0, 2).toUpperCase()}
                    </Text>
                  </View>
                  <Text style={styles.name} numberOfLines={1}>{p.displayName}</Text>
                  <Text style={styles.age}>{AGE_LABELS[p.ageGroup] ?? p.ageGroup}</Text>
                  {p.isViewingBlocked ? (
                    <View style={styles.blockedBadge}>
                      <Text style={styles.blockedBadgeText}>⏸️ Bloqué</Text>
                    </View>
                  ) : (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>▶ Mode enfant</Text>
                    </View>
                  )}
                </TvFocusable>

                <TvFocusable
                  accessibilityRole="button"
                  accessibilityLabel={`Modifier ${p.displayName}`}
                  onPress={() =>
                    navigation.navigate('ParentProfileEdit', {
                      profileId: p.id,
                      displayName: p.displayName,
                    })
                  }
                  focusColor={TV_THEME.focusAccent}
                  style={styles.editBtn}
                  activeOpacity={0.75}
                >
                  <Text style={styles.editBtnText}>✏️ Modifier</Text>
                </TvFocusable>
              </View>
            )
          }}
        />
      )}

      <PinModal
        visible={!!selected}
        profileName={selected?.displayName ?? ''}
        onSubmit={handlePinSubmit}
        onClose={() => setSelected(null)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
  },
  headerCompact: { paddingHorizontal: 14, paddingTop: 12 },
  headerTextWrap: { flex: 1 },
  title: { fontSize: 24, fontWeight: '800', color: '#171a2b', letterSpacing: -0.5 },
  titleCompact: { fontSize: 21 },
  hint: { fontSize: 13, color: '#64748b', marginTop: 3 },
  createBtn: {
    backgroundColor: '#1c90d8',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 42,
    justifyContent: 'center',
  },
  createBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  grid: { paddingHorizontal: 16, paddingBottom: 24, paddingTop: 4 },
  gridCompact: { paddingHorizontal: 12 },
  row: { gap: 12, marginBottom: 12 },
  card: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  cardMainTap: { width: '100%', alignItems: 'center', paddingBottom: 10 },
  avatar: { width: 60, height: 60, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  avatarText: { fontSize: 20, fontWeight: '800' },
  name: { fontSize: 14, fontWeight: '700', color: '#111827', textAlign: 'center' },
  age: { fontSize: 12, color: '#64748b', marginTop: 2 },
  badge: { marginTop: 8, backgroundColor: '#e0f2fe', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { fontSize: 11, color: '#0369a1', fontWeight: '700' },
  blockedBadge: { marginTop: 8, backgroundColor: '#ffe4e6', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
  blockedBadgeText: { fontSize: 11, color: '#be123c', fontWeight: '700' },
  editBtn: {
    width: '100%',
    minHeight: 40,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    marginTop: 4,
  },
  editBtnText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyText: { fontSize: 16, fontWeight: '700', color: '#334155' },
  emptyHint: { fontSize: 13, color: '#64748b', marginTop: 6, textAlign: 'center' },
  emptyCreateBtn: {
    marginTop: 18,
    backgroundColor: '#1c90d8',
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
    minHeight: 44,
    justifyContent: 'center',
  },
  emptyCreateBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  errorText: { fontSize: 14, color: '#b91c1c', textAlign: 'center', marginBottom: 12 },
  retryBtn: {
    backgroundColor: '#1c90d8',
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  retryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
})
