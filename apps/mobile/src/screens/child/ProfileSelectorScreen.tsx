import React, { useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  View, Text, FlatList, StyleSheet,
  ActivityIndicator, Alert, Modal, KeyboardAvoidingView, Platform, useWindowDimensions,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { ChildSessionContext, isWithinSchedule } from '../../hooks/useChildSession'
import { PinModal } from '../../components/PinModal'
import { api, ApiError, ProfileSummary } from '../../api'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { Logo } from '../../components/Logo'
import { TvFocusable } from '../../components/TvFocusable'
import { TvTextInput } from '../../components/TvTextInput'
import { TV_THEME, useIsTV, useTvLayoutMetrics } from '../../utils/tv'
import { computeLayoutMetrics } from '../../utils/responsive'
import { getAuthErrorMessage } from '../../utils/authError'
import { IconText } from '../../components/IconText'
import { Lock, Pause } from 'lucide-react-native'

type Props = NativeStackScreenProps<RootStackParamList, 'ProfileSelector'>

const AGE_LABELS: Record<string, string> = {
  AGE_0_3: '0–3', AGE_4_6: '4–6', AGE_7_9: '7–9', AGE_10_12: '10–12', AGE_13_15: '13–15',
}

const AVATAR_COLORS = ['#0284c7', '#be185d', '#059669', '#d97706', '#4f46e5', '#0891b2']
const AVATAR_TEXT_COLORS = ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff']

export default function ProfileSelectorScreen({ navigation, route }: Props) {
  const auth = useContext(AuthContext)
  const childCtx = useContext(ChildSessionContext)
  const isTV = useIsTV()
  const tvMetrics = useTvLayoutMetrics()
  const { width, height } = useWindowDimensions()
  const metrics = computeLayoutMetrics(width, height)
  const columns = isTV ? tvMetrics.gridColumns : metrics.profileColumns

  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [selected, setSelected] = useState<ProfileSummary | null>(null)
  const [unlockVisible, setUnlockVisible] = useState(false)
  const [parentPassword, setParentPassword] = useState('')
  const [unlockError, setUnlockError] = useState('')
  const [unlocking, setUnlocking] = useState(false)
  // Signing out is sensitive: it goes through the same parent check as leaving child mode.
  const logoutAfterUnlockRef = useRef(false)
  const childCtxRef = useRef(childCtx)
  childCtxRef.current = childCtx

  const fetchProfiles = useCallback(() => {
    if (!auth?.token) return
    setLoadError('')
    api.users.profiles(auth.token)
      .then(profs => {
        setProfiles(profs)

        // En mode TV, activer le mode enfant par défaut dès le chargement initial si aucune session
        const currentChildCtx = childCtxRef.current
        const eligibleTvProfile = profs.find(p => !p.isViewingBlocked && isWithinSchedule(p.viewingSchedule))
        if (isTV && eligibleTvProfile && currentChildCtx && !currentChildCtx.session) {
          void currentChildCtx.set({
            profileId: eligibleTvProfile.id,
            displayName: eligibleTvProfile.displayName,
            ageGroup: eligibleTvProfile.ageGroup,
            dailyLimitMin: eligibleTvProfile.dailyLimitMin,
            sessionLimitMin: eligibleTvProfile.sessionLimitMin,
            viewingSchedule: eligibleTvProfile.viewingSchedule,
          })
          navigation.navigate('ChildPlaylists')
        }
      })
      .catch(err => {
        setLoadError(getAuthErrorMessage(err, 'Impossible de charger les profils. Vérifiez votre connexion.'))
      })
      .finally(() => setLoading(false))
  }, [auth?.token, navigation, isTV])

  useFocusEffect(
    useCallback(() => {
      fetchProfiles()
    }, [fetchProfiles]),
  )

  const handleSelectProfile = (p: ProfileSummary) => {
    if (p.isViewingBlocked) {
      Alert.alert(
        'Visionnage bloqué',
        `Le profil de ${p.displayName} est actuellement bloqué par un parent.`,
      )
      return
    }
    if (!isWithinSchedule(p.viewingSchedule)) {
      Alert.alert(
        'Hors horaires autorisés',
        `Le visionnage pour ${p.displayName} n'est pas autorisé à cette heure-ci.`,
      )
      return
    }
    setSelected(p)
  }

  useEffect(() => {
    if (route.params?.unlockParent) {
      setUnlockVisible(true)
      navigation.setParams({ unlockParent: undefined })
    }
  }, [route.params?.unlockParent, navigation])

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
    navigation.navigate('ChildPlaylists')
  }

  const handleLogout = () => {
    Alert.alert('Déconnexion', 'Le code parent est nécessaire pour se déconnecter. Continuer ?', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Continuer',
        onPress: () => {
          logoutAfterUnlockRef.current = true
          setUnlockError('')
          setUnlockVisible(true)
        },
      },
    ])
  }

  const closeUnlockModal = () => {
    logoutAfterUnlockRef.current = false
    setUnlockVisible(false)
    setParentPassword('')
    setUnlockError('')
  }

  const handleParentUnlock = async () => {
    if (!auth || !parentPassword || unlocking) return
    setUnlockError('')
    setUnlocking(true)
    try {
      await auth.unlockParentMode(parentPassword)
      if (logoutAfterUnlockRef.current) {
        logoutAfterUnlockRef.current = false
        setUnlockVisible(false)
        setParentPassword('')
        await auth.logout()
        return
      }
      await childCtx?.clear()
      setUnlockVisible(false)
      setParentPassword('')
    } catch (error) {
      if (error instanceof ApiError) {
        setUnlockError(error.status === 429 ? 'Trop de tentatives. Réessayez dans une minute.' : error.message || 'Mot de passe incorrect.')
      } else if (error instanceof Error && error.name === 'AbortError') {
        setUnlockError('Le serveur met trop de temps à répondre. Réessayez.')
      } else {
        setUnlockError('Impossible de contacter le serveur. Vérifiez votre connexion.')
      }
      setParentPassword('')
    } finally {
      setUnlocking(false)
    }
  }

  return (
    <View style={[styles.container, isTV && styles.tvContainer]}>
      <SafeAreaView style={[styles.safe, isTV && styles.tvSafe]}>
        <View
          style={[
            styles.header,
            isTV && {
              paddingHorizontal: tvMetrics.overscanX,
              paddingTop: tvMetrics.overscanY,
            },
          ]}
        >
          <Logo size={isTV ? 'md' : 'sm'} dark={isTV} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TvFocusable
              accessibilityRole="button"
              onPress={() => {
                setUnlockError('')
                setUnlockVisible(true)
              }}
              focusColor={TV_THEME.gold}
              style={[styles.parentModeButton, isTV && styles.tvParentModeButton]}
            >
              <IconText icon={Lock} style={[styles.dashboardLink, isTV && { fontSize: 15 }]}>Mode Parent</IconText>
            </TvFocusable>
          </View>
        </View>

        <View style={[styles.titleBlock, isTV && { marginTop: 12, marginBottom: 32 }]}>
          <Text style={[styles.title, isTV && styles.tvTitle]}>Qui regarde ?</Text>
          <Text style={[styles.subtitle, isTV && styles.tvSubtitle]}>
            {isTV ? 'Sélectionne ton profil avec la télécommande' : 'Touche ton prénom pour commencer !'}
          </Text>
        </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 64 }} size="large" color="#38bdf8" />
      ) : loadError ? (
        <View style={styles.emptyState}>
          <Text style={[styles.emptyText, isTV && { color: TV_THEME.textPrimary }]}>{loadError}</Text>
          <TvFocusable style={styles.retryBtn} onPress={fetchProfiles} hasTVPreferredFocus>
            <Text style={styles.retryBtnText}>Réessayer</Text>
          </TvFocusable>
        </View>
      ) : profiles.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={[styles.emptyText, isTV && { color: TV_THEME.textPrimary }]}>Aucun profil enfant disponible.</Text>
          <Text style={[styles.linkText, isTV && { color: TV_THEME.accent }]}>
            Le parent peut créer un profil après avoir déverrouillé le Mode Parent.
          </Text>
        </View>
      ) : (
          <FlatList
          key={`child-cols-${columns}`}
          data={profiles}
          keyExtractor={p => p.id}
          numColumns={columns}
          removeClippedSubviews={false}
          contentContainerStyle={[
            styles.grid,
            metrics.isCompact && styles.gridCompact,
            isTV && { paddingHorizontal: tvMetrics.overscanX, paddingBottom: tvMetrics.overscanY },
          ]}
          columnWrapperStyle={styles.row}
          renderItem={({ item: p, index }) => {
            const bg = AVATAR_COLORS[index % AVATAR_COLORS.length]
            const fg = AVATAR_TEXT_COLORS[index % AVATAR_TEXT_COLORS.length]
            return (
              <TvFocusable
                style={[styles.profileCard, isTV && styles.tvProfileCard]}
                focusScale={1.07}
                onPress={() => handleSelectProfile(p)}
                hasTVPreferredFocus={isTV && index === 0}
              >
                <View style={[styles.avatar, isTV && styles.tvAvatar, { backgroundColor: bg }]}>
                  {/* No profile picture on this screen: a plain initial keeps it light and quick to scan. */}
                  <Text style={[styles.avatarText, isTV && { fontSize: 32 }, { color: fg }]}>
                    {p.displayName.trim().charAt(0).toUpperCase() || '?'}
                  </Text>
                </View>
                <Text style={[styles.profileName, isTV && styles.tvProfileName]} numberOfLines={1}>{p.displayName}</Text>
                <Text style={[styles.profileAge, isTV && styles.tvProfileAge]}>{AGE_LABELS[p.ageGroup] ?? p.ageGroup} ans</Text>
                {p.isViewingBlocked ? (
                  <IconText icon={Pause} style={styles.blockedText} containerStyle={{ marginTop: 6 }}>Bloqué</IconText>
                ) : null}
              </TvFocusable>
            )
          }}
        />
      )}

      {!isTV ? (
        <TvFocusable style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutText}>Se déconnecter</Text>
        </TvFocusable>
      ) : null}

      <PinModal
        visible={!!selected}
        profileName={selected?.displayName ?? ''}
        onSubmit={handlePinSubmit}
        onClose={() => setSelected(null)}
      />

      {/* Modal de déverrouillage Mode Parent */}
      <Modal visible={unlockVisible} transparent animationType="fade" onRequestClose={closeUnlockModal}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Accès Parent</Text>
            <Text style={styles.modalSubtitle}>Entrez votre mot de passe pour accéder aux réglages parentaux.</Text>

            {unlockError ? <Text style={styles.errorText}>{unlockError}</Text> : null}

            <TvTextInput
              style={[styles.input, isTV && styles.tvInput]}
              value={parentPassword}
              onChangeText={setParentPassword}
              placeholder="Mot de passe du compte"
              placeholderTextColor="#94a3b8"
              secureTextEntry
              autoCapitalize="none"
              autoFocus
              focusColor={TV_THEME.gold}
              onSubmitEditing={handleParentUnlock}
            />

            <View style={styles.modalActions}>
              <TvFocusable style={styles.cancelBtn} focusColor={TV_THEME.focusAccent} focusScale={1.05} onPress={closeUnlockModal}>
                <Text style={styles.cancelBtnText}>Annuler</Text>
              </TvFocusable>

              <TvFocusable
                style={[styles.confirmBtn, (!parentPassword || unlocking) && styles.disabledBtn]}
                focusColor={TV_THEME.gold}
                focusScale={1.05}
                onPress={handleParentUnlock}
                disabled={!parentPassword || unlocking}
              >
                {unlocking ? <ActivityIndicator color="#fff" /> : <Text style={styles.confirmBtnText}>Accéder</Text>}
              </TvFocusable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#ffffff' },
  tvContainer: { backgroundColor: TV_THEME.bg },
  safe: { flex: 1, backgroundColor: '#ffffff' },
  tvSafe: { backgroundColor: TV_THEME.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  parentModeButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#1c90d8',
    shadowColor: '#1c90d8',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  tvParentModeButton: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: TV_THEME.surface,
    borderWidth: 1,
    borderColor: TV_THEME.borderStrong,
  },
  dashboardLink: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 13,
  },
  titleBlock: {
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 28,
  },
  title: {
    fontSize: 28,
    fontWeight: '900',
    color: '#000000',
    letterSpacing: -0.5,
  },
  tvTitle: {
    fontSize: 38,
    color: TV_THEME.textPrimary,
  },
  subtitle: {
    fontSize: 14,
    color: '#1c90d8',
    fontWeight: '700',
    marginTop: 6,
  },
  tvSubtitle: {
    fontSize: 17,
    color: TV_THEME.accent,
    marginTop: 8,
  },
  grid: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  gridCompact: {
    paddingHorizontal: 12,
  },
  blockedText: {
    marginTop: 6,
    fontSize: 11,
    fontWeight: '700',
    color: '#fb7185',
  },
  row: {
    gap: 16,
  },
  profileCard: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderRadius: 24,
    paddingVertical: 20,
    paddingHorizontal: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.08)',
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  tvProfileCard: {
    backgroundColor: TV_THEME.surface,
    borderColor: TV_THEME.border,
    borderWidth: 2,
    borderRadius: 22,
    paddingVertical: 28,
    paddingHorizontal: 16,
    marginBottom: 20,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  tvAvatar: {
    width: 108,
    height: 108,
    borderRadius: 54,
    marginBottom: 16,
  },
  avatarText: {
    fontSize: 24,
    fontWeight: '900',
  },
  profileName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#000000',
    marginBottom: 4,
  },
  tvProfileName: {
    fontSize: 20,
    color: TV_THEME.textPrimary,
    marginBottom: 6,
  },
  profileAge: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1c90d8',
    backgroundColor: 'rgba(28, 144, 216, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  tvProfileAge: {
    fontSize: 14,
    color: TV_THEME.accent,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
  },
  logoutBtn: {
    alignSelf: 'center',
    marginBottom: 20,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  logoutText: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '700',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  emptyText: {
    fontSize: 16,
    color: '#000000',
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  linkText: {
    fontSize: 13,
    color: '#1c90d8',
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#1c90d8',
  },
  retryBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 13,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#0f172a',
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#f8fafc',
    marginBottom: 8,
  },
  modalSubtitle: {
    fontSize: 13,
    color: '#94a3b8',
    marginBottom: 16,
    lineHeight: 18,
  },
  errorText: {
    color: '#f87171',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 14,
    backgroundColor: '#1e293b',
    color: '#f8fafc',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    marginBottom: 16,
  },
  tvInput: {
    height: 50,
    fontSize: 16,
    borderWidth: 2,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#334155',
  },
  cancelBtnText: {
    color: '#94a3b8',
    fontWeight: '700',
    fontSize: 13,
  },
  confirmBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#0284c7',
  },
  disabledBtn: {
    opacity: 0.5,
  },
  confirmBtnText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 13,
  },
})
