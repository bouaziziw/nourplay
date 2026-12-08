import React, { useCallback, useContext, useEffect, useState } from 'react'
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert,
  ScrollView, Switch, Modal, Linking,
} from 'react-native'
import { AuthContext } from '../../hooks/useAuth'
import { api, NotificationPreference, TvSessionInfo } from '../../api'
import { PasswordInput } from '../../components/PasswordInput'
import { TvFocusable } from '../../components/TvFocusable'
import { TvTextInput } from '../../components/TvTextInput'
import { TV_THEME, useIsTV } from '../../utils/tv'
import { getAuthErrorMessage } from '../../utils/authError'

interface UserInfo {
  id: string
  email: string
  role: string
  locale: string
  twoFactorEnabled: boolean
  weeklyDigestEnabled?: boolean
}

const APP_WEB_URL = process.env.EXPO_PUBLIC_APP_URL ?? 'https://nour-play.app'
const LOCALES = ['fr', 'en', 'ar', 'es'] as const
const SUPPORT_CATEGORIES = [
  { value: 'QUESTION_GENERAL', label: 'Question générale' },
  { value: 'TECHNICAL_ISSUE', label: 'Problème technique' },
  { value: 'PARENTAL_CONTROL', label: 'Contrôle parental' },
  { value: 'BILLING_SUBSCRIPTION', label: 'Abonnement' },
]

export default function AccountScreen() {
  const auth = useContext(AuthContext)
  const isTV = useIsTV()
  const [user, setUser] = useState<UserInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [digestUpdating, setDigestUpdating] = useState(false)

  // Password change modal
  const [showPwdModal, setShowPwdModal] = useState(false)
  const [currentPwd, setCurrentPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [pwdSaving, setPwdSaving] = useState(false)
  const [pwdError, setPwdError] = useState('')

  // Support modal
  const [showSupportModal, setShowSupportModal] = useState(false)
  const [supportCat, setSupportCat] = useState('QUESTION_GENERAL')
  const [supportSubject, setSupportSubject] = useState('')
  const [supportMessage, setSupportMessage] = useState('')
  const [supportSending, setSupportSending] = useState(false)
  const [supportError, setSupportError] = useState('')

  // Notification preferences modal
  const [showNotifModal, setShowNotifModal] = useState(false)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreference[]>([])
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false)

  // TV Cast modal
  const [showTvModal, setShowTvModal] = useState(false)
  const [tvCode, setTvCode] = useState('')
  const [tvSessions, setTvSessions] = useState<TvSessionInfo[]>([])
  const [tvStatusMsg, setTvStatusMsg] = useState('')

  const loadAccount = useCallback(() => {
    if (!auth?.token) return
    setLoading(true)
    setLoadError('')
    api.users.me(auth.token)
      .then(setUser)
      .catch(err => setLoadError(getAuthErrorMessage(err, 'Impossible de charger les informations du compte.')))
      .finally(() => setLoading(false))
  }, [auth?.token])

  useEffect(() => {
    loadAccount()
  }, [loadAccount])

  const handleChangeLocale = async (nextLocale: string) => {
    if (!auth?.token || !user || user.locale === nextLocale) return
    const prev = user.locale
    setUser({ ...user, locale: nextLocale })
    try {
      await api.users.updateLocale(auth.token, nextLocale)
    } catch (err) {
      setUser({ ...user, locale: prev })
      Alert.alert('Erreur', getAuthErrorMessage(err, 'Impossible de changer la langue.'))
    }
  }

  const handleToggleDigest = async (next: boolean) => {
    if (!auth?.token || !user || digestUpdating) return
    const prev = user.weeklyDigestEnabled ?? true
    setUser({ ...user, weeklyDigestEnabled: next })
    setDigestUpdating(true)
    try {
      await api.users.setDigestPreference(auth.token, next)
    } catch (err) {
      setUser({ ...user, weeklyDigestEnabled: prev })
      Alert.alert('Erreur', getAuthErrorMessage(err, 'Impossible de modifier cette préférence.'))
    } finally {
      setDigestUpdating(false)
    }
  }

  const handleSavePassword = async () => {
    if (!auth?.token || pwdSaving) return
    if (newPwd.length < 8) {
      setPwdError('Le nouveau mot de passe doit comporter au moins 8 caractères.')
      return
    }
    if (newPwd !== confirmPwd) {
      setPwdError('Les nouveaux mots de passe ne correspondent pas.')
      return
    }
    setPwdError('')
    setPwdSaving(true)
    try {
      await api.users.changePassword(auth.token, {
        currentPassword: currentPwd || undefined,
        newPassword: newPwd,
      })
      setShowPwdModal(false)
      setCurrentPwd('')
      setNewPwd('')
      setConfirmPwd('')
      Alert.alert('Succès', 'Votre mot de passe a été modifié.')
    } catch (err) {
      setPwdError(getAuthErrorMessage(err, 'Impossible de modifier le mot de passe.'))
    } finally {
      setPwdSaving(false)
    }
  }

  const handleSendSupport = async () => {
    if (!auth?.token || supportSending) return
    if (supportSubject.trim().length < 3) {
      setSupportError('L’objet doit contenir au moins 3 caractères.')
      return
    }
    if (supportMessage.trim().length < 10) {
      setSupportError('Le message doit contenir au moins 10 caractères.')
      return
    }
    setSupportError('')
    setSupportSending(true)
    try {
      await api.support.submitContact(auth.token, {
        category: supportCat,
        subject: supportSubject.trim(),
        message: supportMessage.trim(),
      })
      setShowSupportModal(false)
      setSupportSubject('')
      setSupportMessage('')
      Alert.alert('Message envoyé', 'Notre équipe vous répondra par email dans les plus brefs délais.')
    } catch (err) {
      setSupportError(getAuthErrorMessage(err, 'Impossible d’envoyer votre message.'))
    } finally {
      setSupportSending(false)
    }
  }

  const handleLogout = () => {
    Alert.alert('Déconnexion', 'Voulez-vous vous déconnecter ?', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Déconnexion', style: 'destructive', onPress: () => auth?.logout() },
    ])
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
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>Mon compte</Text>
        </View>

        {loadError ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{loadError}</Text>
            <TvFocusable style={styles.retryBtn} focusColor={TV_THEME.gold} onPress={loadAccount}>
              <Text style={styles.retryBtnText}>Réessayer</Text>
            </TvFocusable>
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.avatarWrap}>
            <Text style={styles.avatarText}>
              {user?.email?.slice(0, 2).toUpperCase() ?? '??'}
            </Text>
          </View>
          <Text style={styles.email}>{user?.email}</Text>
          <Text style={styles.role}>{user?.role?.toLowerCase()}</Text>
        </View>

        <View style={styles.section}>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Authentification à deux facteurs</Text>
            <View style={[styles.badge, user?.twoFactorEnabled ? styles.badgeOn : styles.badgeOff]}>
              <Text style={[styles.badgeText, user?.twoFactorEnabled ? styles.badgeTextOn : styles.badgeTextOff]}>
                {user?.twoFactorEnabled ? 'Activée' : 'Désactivée'}
              </Text>
            </View>
          </View>
          <View style={styles.divider} />

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Langue</Text>
            <View style={styles.langRow}>
              {LOCALES.map(loc => {
                const active = (user?.locale ?? 'fr') === loc
                return (
                  <TvFocusable
                    key={loc}
                    focusColor={TV_THEME.brandBlue}
                    style={[styles.langChip, active && styles.langChipActive]}
                    onPress={() => { void handleChangeLocale(loc) }}
                  >
                    <Text style={[styles.langChipText, active && styles.langChipTextActive]}>
                      {loc.toUpperCase()}
                    </Text>
                  </TvFocusable>
                )
              })}
            </View>
          </View>
          <View style={styles.divider} />

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Résumé hebdomadaire</Text>
            <Switch
              value={user?.weeklyDigestEnabled ?? true}
              onValueChange={v => { void handleToggleDigest(v) }}
              disabled={digestUpdating}
              trackColor={{ false: '#cbd5e1', true: '#7dd3fc' }}
              thumbColor={(user?.weeklyDigestEnabled ?? true) ? '#1c90d8' : '#f8fafc'}
            />
          </View>
        </View>

        <View style={styles.section}>
          <TvFocusable
            style={styles.row}
            focusColor={TV_THEME.focusAccent}
            onPress={() => { setPwdError(''); setShowPwdModal(true) }}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>🔑 Modifier mon mot de passe</Text>
            <Text style={styles.chevron}>›</Text>
          </TvFocusable>
          <View style={styles.divider} />
          <TvFocusable
            style={styles.row}
            focusColor={TV_THEME.focusAccent}
            onPress={() => {
              if (auth?.token) {
                void api.notifications.getPreferences(auth.token).then(setNotifPrefs).catch(() => {})
              }
              setShowNotifModal(true)
            }}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>🔔 Préférences de notifications</Text>
            <Text style={styles.chevron}>›</Text>
          </TvFocusable>
          <View style={styles.divider} />
          <TvFocusable
            style={styles.row}
            focusColor={TV_THEME.focusAccent}
            onPress={() => {
              setTvStatusMsg('')
              if (auth?.token) {
                void api.tvCast.listSessions(auth.token).then(setTvSessions).catch(() => {})
              }
              setShowTvModal(true)
            }}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>📺 Diffuser sur TV (Jumelage)</Text>
            <Text style={styles.chevron}>›</Text>
          </TvFocusable>
          <View style={styles.divider} />
          <TvFocusable
            style={styles.row}
            focusColor={TV_THEME.focusAccent}
            onPress={() => { setSupportError(''); setShowSupportModal(true) }}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>💬 Support &amp; Contact</Text>
            <Text style={styles.chevron}>›</Text>
          </TvFocusable>
          <View style={styles.divider} />
          <TvFocusable
            style={styles.row}
            focusColor={TV_THEME.focusAccent}
            onPress={() => void Linking.openURL(`${APP_WEB_URL}/${user?.locale || 'fr'}/dashboard/subscription`)}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>💳 Gérer mon abonnement</Text>
            <Text style={styles.chevron}>›</Text>
          </TvFocusable>
          <View style={styles.divider} />
          <TvFocusable
            style={styles.row}
            focusColor={TV_THEME.focusAccent}
            onPress={() => void Linking.openURL(`${APP_WEB_URL}/${user?.locale || 'fr'}/legal/privacy`)}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>🛡️ Confidentialité &amp; CGU</Text>
            <Text style={styles.chevron}>›</Text>
          </TvFocusable>
        </View>

        <TvFocusable style={styles.logoutBtn} focusColor={TV_THEME.danger} onPress={handleLogout} activeOpacity={0.8}>
          <Text style={styles.logoutText}>Se déconnecter</Text>
        </TvFocusable>
      </ScrollView>

      {/* Change Password Modal */}
      <Modal visible={showPwdModal} transparent animationType="slide" onRequestClose={() => setShowPwdModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowPwdModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.handle} />
          <Text style={styles.modalTitle}>Modifier le mot de passe</Text>
          {pwdError ? <Text style={styles.modalErr}>{pwdError}</Text> : null}

          <PasswordInput
            value={currentPwd}
            onChangeText={setCurrentPwd}
            placeholder="Mot de passe actuel"
            placeholderTextColor="#9ca3af"
            accessibilityLabel="Mot de passe actuel"
          />
          <PasswordInput
            value={newPwd}
            onChangeText={setNewPwd}
            placeholder="Nouveau mot de passe (min. 8 car.)"
            placeholderTextColor="#9ca3af"
            accessibilityLabel="Nouveau mot de passe"
          />
          <PasswordInput
            value={confirmPwd}
            onChangeText={setConfirmPwd}
            placeholder="Confirmer le nouveau mot de passe"
            placeholderTextColor="#9ca3af"
            accessibilityLabel="Confirmer le nouveau mot de passe"
          />
          <TvFocusable
            style={[styles.modalBtn, pwdSaving && { opacity: 0.6 }]}
            focusColor={TV_THEME.gold}
            onPress={() => { void handleSavePassword() }}
            disabled={pwdSaving}
          >
            {pwdSaving ? <ActivityIndicator color="#fff" /> : <Text style={styles.modalBtnText}>Enregistrer</Text>}
          </TvFocusable>
          <TvFocusable style={styles.modalCancelBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowPwdModal(false)}>
            <Text style={styles.modalCancelText}>Fermer</Text>
          </TvFocusable>
        </View>
      </Modal>

      {/* Support Modal */}
      <Modal visible={showSupportModal} transparent animationType="slide" onRequestClose={() => setShowSupportModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowSupportModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.handle} />
          <Text style={styles.modalTitle}>Contacter le support</Text>
          {supportError ? <Text style={styles.modalErr}>{supportError}</Text> : null}

          <View style={styles.catRow}>
            {SUPPORT_CATEGORIES.map(c => (
              <TvFocusable
                key={c.value}
                focusColor={TV_THEME.brandBlue}
                style={[styles.langChip, supportCat === c.value && styles.langChipActive]}
                onPress={() => setSupportCat(c.value)}
              >
                <Text style={[styles.langChipText, supportCat === c.value && styles.langChipTextActive]}>
                  {c.label}
                </Text>
              </TvFocusable>
            ))}
          </View>

          <TvTextInput
            style={styles.modalInput}
            value={supportSubject}
            onChangeText={setSupportSubject}
            placeholder="Objet"
            placeholderTextColor="#9ca3af"
            focusColor={TV_THEME.brandBlue}
          />
          <TvTextInput
            style={[styles.modalInput, { height: 96, textAlignVertical: 'top', paddingTop: 10 }]}
            value={supportMessage}
            onChangeText={setSupportMessage}
            multiline
            placeholder="Décrivez votre demande (min. 10 caractères)..."
            placeholderTextColor="#9ca3af"
            focusColor={TV_THEME.brandBlue}
          />
          <TvFocusable
            style={[styles.modalBtn, supportSending && { opacity: 0.6 }]}
            focusColor={TV_THEME.gold}
            onPress={() => { void handleSendSupport() }}
            disabled={supportSending}
          >
            {supportSending ? <ActivityIndicator color="#fff" /> : <Text style={styles.modalBtnText}>Envoyer</Text>}
          </TvFocusable>
          <TvFocusable style={styles.modalCancelBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowSupportModal(false)}>
            <Text style={styles.modalCancelText}>Fermer</Text>
          </TvFocusable>
        </View>
      </Modal>

      {/* Notification Preferences Modal */}
      <Modal visible={showNotifModal} transparent animationType="slide" onRequestClose={() => setShowNotifModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowNotifModal(false)} />
        <View style={[styles.modalSheet, { maxHeight: '80%' }]}>
          <View style={styles.handle} />
          <Text style={styles.modalTitle}>Alertes parentales</Text>
          <ScrollView style={{ maxHeight: 340 }}>
            {notifPrefs.map(pref => (
              <View key={pref.eventType} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a', marginBottom: 6 }}>
                  {pref.eventType.replace(/_/g, ' ')}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {(['inAppEnabled', 'pushEnabled', 'emailEnabled'] as const).map(channel => {
                    const active = pref[channel]
                    const label = channel === 'inAppEnabled' ? 'In-app' : channel === 'pushEnabled' ? 'Push' : 'Email'
                    return (
                      <TvFocusable
                        key={channel}
                        style={[styles.langChip, active && styles.langChipActive]}
                        focusColor={TV_THEME.gold}
                        onPress={() => setNotifPrefs(prev => prev.map(p => (p.eventType === pref.eventType ? { ...p, [channel]: !active } : p)))}
                      >
                        <Text style={[styles.langChipText, active && styles.langChipTextActive]}>{label}</Text>
                      </TvFocusable>
                    )
                  })}
                  {(['INSTANT', 'DAILY', 'WEEKLY'] as const).map(freq => {
                    const active = pref.frequency === freq
                    const label = freq === 'INSTANT' ? 'Instantané' : freq === 'DAILY' ? 'Quotidien' : 'Hebdo'
                    return (
                      <TvFocusable
                        key={freq}
                        style={[styles.langChip, active && styles.langChipActive]}
                        focusColor={TV_THEME.gold}
                        onPress={() => setNotifPrefs(prev => prev.map(p => (p.eventType === pref.eventType ? { ...p, frequency: freq } : p)))}
                      >
                        <Text style={[styles.langChipText, active && styles.langChipTextActive]}>{label}</Text>
                      </TvFocusable>
                    )
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
          <TvFocusable
            style={[styles.modalBtn, { marginTop: 12 }, savingNotifPrefs && { opacity: 0.6 }]}
            focusColor={TV_THEME.gold}
            hasTVPreferredFocus={isTV}
            disabled={savingNotifPrefs}
            onPress={() => {
              if (!auth?.token) return
              setSavingNotifPrefs(true)
              void api.notifications.updatePreferences(auth.token, notifPrefs)
                .then(updated => {
                  setNotifPrefs(updated)
                  setShowNotifModal(false)
                })
                .finally(() => setSavingNotifPrefs(false))
            }}
          >
            <Text style={styles.modalBtnText}>{savingNotifPrefs ? 'Enregistrement…' : 'Enregistrer'}</Text>
          </TvFocusable>
          <TvFocusable style={styles.modalCancelBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowNotifModal(false)}>
            <Text style={styles.modalCancelText}>Fermer</Text>
          </TvFocusable>
        </View>
      </Modal>

      {/* TV Cast Pairing Modal */}
      <Modal visible={showTvModal} transparent animationType="slide" onRequestClose={() => setShowTvModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowTvModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.handle} />
          <Text style={styles.modalTitle}>📺 Diffuser sur TV</Text>
          {tvStatusMsg ? <Text style={{ color: '#0369a1', fontSize: 12, marginBottom: 8 }}>{tvStatusMsg}</Text> : null}
          <TvTextInput
            style={styles.modalInput}
            value={tvCode}
            onChangeText={t => setTvCode(t.toUpperCase())}
            maxLength={6}
            autoCapitalize="characters"
            placeholder="Code TV (6 caractères, ex: AB12CD)"
            placeholderTextColor="#9ca3af"
            focusColor={TV_THEME.brandBlue}
          />
          <TvFocusable
            style={[styles.modalBtn, tvCode.trim().length !== 6 && { opacity: 0.5 }]}
            focusColor={TV_THEME.gold}
            hasTVPreferredFocus={isTV}
            disabled={tvCode.trim().length !== 6}
            onPress={() => {
              if (!auth?.token) return
              void api.tvCast.pair(auth.token, tvCode.trim())
                .then(paired => {
                  setTvCode('')
                  setTvStatusMsg(`TV « ${paired.deviceName} » jumelée !`)
                  return api.tvCast.listSessions(auth.token!).then(setTvSessions)
                })
                .catch(err => setTvStatusMsg(getAuthErrorMessage(err, 'Code invalide.')))
            }}
          >
            <Text style={styles.modalBtnText}>Jumeler la TV</Text>
          </TvFocusable>
          <TvFocusable style={styles.modalCancelBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowTvModal(false)}>
            <Text style={styles.modalCancelText}>Fermer</Text>
          </TvFocusable>
          {tvSessions.map(s => (
            <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9' }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#0f172a' }}>{s.deviceName} ({s.pairingCode})</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TvFocusable
                  style={styles.langChip}
                  focusColor={TV_THEME.gold}
                  onPress={() => auth?.token && void api.tvCast.sendCommand(auth.token, s.id, { type: 'PLAY' })}
                >
                  <Text style={styles.langChipText}>▶</Text>
                </TvFocusable>
                <TvFocusable
                  style={styles.langChip}
                  focusColor={TV_THEME.gold}
                  onPress={() => auth?.token && void api.tvCast.sendCommand(auth.token, s.id, { type: 'PAUSE' })}
                >
                  <Text style={styles.langChipText}>⏸</Text>
                </TvFocusable>
                <TvFocusable
                  style={styles.langChip}
                  focusColor="#dc2626"
                  onPress={() => auth?.token && void api.tvCast.sendCommand(auth.token, s.id, { type: 'STOP' })}
                >
                  <Text style={styles.langChipText}>⏹</Text>
                </TvFocusable>
              </View>
            </View>
          ))}
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  content: { paddingBottom: 24 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  title: { fontSize: 22, fontWeight: '800', color: '#111827' },
  card: { marginHorizontal: 16, backgroundColor: '#fff', borderRadius: 20, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: '#f1f5f9', shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 10, elevation: 2 },
  avatarWrap: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#def0fa', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  avatarText: { fontSize: 24, fontWeight: '800', color: '#1c90d8' },
  email: { fontSize: 15, fontWeight: '600', color: '#111827' },
  role: { fontSize: 12, color: '#9ca3af', marginTop: 2, textTransform: 'capitalize' },
  section: { marginHorizontal: 16, marginTop: 16, backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#f1f5f9', shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 8, elevation: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, minHeight: 50 },
  rowLabel: { fontSize: 14, color: '#374151', fontWeight: '500' },
  chevron: { fontSize: 20, color: '#94a3b8' },
  divider: { height: 1, backgroundColor: '#f3f4f6', marginHorizontal: 16 },
  badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  badgeOn: { backgroundColor: '#d1fae5' },
  badgeOff: { backgroundColor: '#f3f4f6' },
  badgeText: { fontSize: 12, fontWeight: '600' },
  badgeTextOn: { color: '#065f46' },
  badgeTextOff: { color: '#6b7280' },
  langRow: { flexDirection: 'row', gap: 6 },
  langChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  langChipActive: { borderColor: '#1c90d8', backgroundColor: '#e0f2fe' },
  langChipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  langChipTextActive: { color: '#0369a1', fontWeight: '700' },
  logoutBtn: { marginHorizontal: 16, marginTop: 24, backgroundColor: '#fef2f2', borderRadius: 14, paddingVertical: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#fecaca' },
  logoutText: { fontSize: 14, color: '#ef4444', fontWeight: '700' },
  errorCard: { marginHorizontal: 16, marginBottom: 16, padding: 16, borderRadius: 16, backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca', alignItems: 'center' },
  errorText: { fontSize: 13, color: '#b91c1c', textAlign: 'center', marginBottom: 10 },
  retryBtn: { backgroundColor: '#1c90d8', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 8 },
  retryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingBottom: 28 },
  handle: { width: 40, height: 4, backgroundColor: '#e5e7eb', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 14 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 12 },
  modalErr: { color: '#dc2626', fontSize: 13, fontWeight: '600', marginBottom: 10 },
  modalInput: { height: 44, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 12, fontSize: 14, color: '#0f172a', marginBottom: 12 },
  modalBtn: { height: 46, backgroundColor: '#1c90d8', borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  modalBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  modalCancelBtn: { marginTop: 10, backgroundColor: '#f3f4f6', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  modalCancelText: { fontSize: 14, fontWeight: '600', color: '#374151' },
  catRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
})
