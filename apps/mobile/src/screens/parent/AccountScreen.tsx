import React, { useCallback, useContext, useEffect, useState } from 'react'
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert,
  ScrollView, Switch, TextInput, Modal, Linking,
} from 'react-native'
import { AuthContext } from '../../hooks/useAuth'
import { api } from '../../api'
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
            <TouchableOpacity style={styles.retryBtn} onPress={loadAccount}>
              <Text style={styles.retryBtnText}>Réessayer</Text>
            </TouchableOpacity>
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
                  <TouchableOpacity
                    key={loc}
                    style={[styles.langChip, active && styles.langChipActive]}
                    onPress={() => { void handleChangeLocale(loc) }}
                  >
                    <Text style={[styles.langChipText, active && styles.langChipTextActive]}>
                      {loc.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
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
          <TouchableOpacity
            style={styles.row}
            onPress={() => { setPwdError(''); setShowPwdModal(true) }}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>🔑 Modifier mon mot de passe</Text>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
          <View style={styles.divider} />
          <TouchableOpacity
            style={styles.row}
            onPress={() => { setSupportError(''); setShowSupportModal(true) }}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>💬 Support &amp; Contact</Text>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
          <View style={styles.divider} />
          <TouchableOpacity
            style={styles.row}
            onPress={() => void Linking.openURL(`${APP_WEB_URL}/${user?.locale || 'fr'}/dashboard/subscription`)}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>💳 Gérer mon abonnement</Text>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
          <View style={styles.divider} />
          <TouchableOpacity
            style={styles.row}
            onPress={() => void Linking.openURL(`${APP_WEB_URL}/${user?.locale || 'fr'}/legal/privacy`)}
            activeOpacity={0.7}
          >
            <Text style={styles.rowLabel}>🛡️ Confidentialité &amp; CGU</Text>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
          <Text style={styles.logoutText}>Se déconnecter</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Change Password Modal */}
      <Modal visible={showPwdModal} transparent animationType="slide" onRequestClose={() => setShowPwdModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowPwdModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.handle} />
          <Text style={styles.modalTitle}>Modifier le mot de passe</Text>
          {pwdError ? <Text style={styles.modalErr}>{pwdError}</Text> : null}

          <TextInput
            style={styles.modalInput}
            value={currentPwd}
            onChangeText={setCurrentPwd}
            secureTextEntry
            placeholder="Mot de passe actuel"
            placeholderTextColor="#9ca3af"
          />
          <TextInput
            style={styles.modalInput}
            value={newPwd}
            onChangeText={setNewPwd}
            secureTextEntry
            placeholder="Nouveau mot de passe (min. 8 car.)"
            placeholderTextColor="#9ca3af"
          />
          <TextInput
            style={styles.modalInput}
            value={confirmPwd}
            onChangeText={setConfirmPwd}
            secureTextEntry
            placeholder="Confirmer le nouveau mot de passe"
            placeholderTextColor="#9ca3af"
          />
          <TouchableOpacity
            style={[styles.modalBtn, pwdSaving && { opacity: 0.6 }]}
            onPress={() => { void handleSavePassword() }}
            disabled={pwdSaving}
          >
            {pwdSaving ? <ActivityIndicator color="#fff" /> : <Text style={styles.modalBtnText}>Enregistrer</Text>}
          </TouchableOpacity>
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
              <TouchableOpacity
                key={c.value}
                style={[styles.langChip, supportCat === c.value && styles.langChipActive]}
                onPress={() => setSupportCat(c.value)}
              >
                <Text style={[styles.langChipText, supportCat === c.value && styles.langChipTextActive]}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            style={styles.modalInput}
            value={supportSubject}
            onChangeText={setSupportSubject}
            placeholder="Objet"
            placeholderTextColor="#9ca3af"
          />
          <TextInput
            style={[styles.modalInput, { height: 96, textAlignVertical: 'top', paddingTop: 10 }]}
            value={supportMessage}
            onChangeText={setSupportMessage}
            multiline
            placeholder="Décrivez votre demande (min. 10 caractères)..."
            placeholderTextColor="#9ca3af"
          />
          <TouchableOpacity
            style={[styles.modalBtn, supportSending && { opacity: 0.6 }]}
            onPress={() => { void handleSendSupport() }}
            disabled={supportSending}
          >
            {supportSending ? <ActivityIndicator color="#fff" /> : <Text style={styles.modalBtnText}>Envoyer</Text>}
          </TouchableOpacity>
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
  catRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
})
