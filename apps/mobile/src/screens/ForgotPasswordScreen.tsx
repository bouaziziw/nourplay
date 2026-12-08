import React, { useState } from 'react'
import {
  View, Text, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../navigation/AppNavigator'
import { api } from '../api'
import { Logo } from '../components/Logo'
import { TvFocusable } from '../components/TvFocusable'
import { TvTextInput } from '../components/TvTextInput'
import { TV_THEME } from '../utils/tv'
import { extractTokenFromInput, getAuthErrorMessage, isStrongPassword, isValidEmail } from '../utils/authError'

type Props = NativeStackScreenProps<RootStackParamList, 'ForgotPassword'>

export default function ForgotPasswordScreen({ navigation, route }: Props) {
  const [email, setEmail] = useState(route.params?.email ?? '')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  // Optional direct reset using token/link from email
  const [showResetForm, setShowResetForm] = useState(false)
  const [tokenInput, setTokenInput] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [resetDone, setResetDone] = useState(false)

  const handleSend = async () => {
    const cleanEmail = email.trim().toLowerCase()
    if (!isValidEmail(cleanEmail)) {
      setError('Veuillez saisir une adresse email valide.')
      return
    }
    setError('')
    setLoading(true)
    try {
      await api.auth.forgotPassword(cleanEmail)
      setSent(true)
    } catch (e) {
      setError(getAuthErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  const handleResetPassword = async () => {
    const token = extractTokenFromInput(tokenInput)
    if (token.length !== 64 && !token.startsWith('np_')) {
      setError('Collez le lien complet reçu par email ou le code de réinitialisation.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.')
      return
    }
    if (!isStrongPassword(newPassword)) {
      setError('Le mot de passe doit contenir au moins 12 caractères, une majuscule, un chiffre et un caractère spécial (@$!%*?&).')
      return
    }
    setError('')
    setLoading(true)
    try {
      await api.auth.resetPassword(token, newPassword)
      setResetDone(true)
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Lien expiré ou invalide. Faites une nouvelle demande.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kav}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Logo size="lg" style={{ marginBottom: 12 }} />
            <Text style={styles.subtitle}>La plateforme vidéo sécurisée pour vos enfants</Text>
          </View>

          <View style={styles.card}>
            {resetDone ? (
              <View style={styles.centerBox}>
                <View style={styles.successCircle}>
                  <Text style={styles.successIcon}>✓</Text>
                </View>
                <Text style={styles.cardTitle}>Mot de passe modifié</Text>
                <Text style={styles.descCenter}>
                  Vous pouvez maintenant vous connecter avec votre nouveau mot de passe.
                </Text>
                <TvFocusable style={styles.btn} focusColor={TV_THEME.gold} onPress={() => navigation.navigate('Login')}>
                  <Text style={styles.btnText}>Se connecter</Text>
                </TvFocusable>
              </View>
            ) : showResetForm ? (
              <>
                <Text style={styles.cardTitle}>Réinitialiser le mot de passe</Text>
                <Text style={styles.desc}>
                  Collez le lien ou le code reçu par email, puis choisissez un nouveau mot de passe.
                </Text>

                {error ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <Text style={styles.label}>Lien ou code de réinitialisation</Text>
                <TvTextInput
                  style={styles.input}
                  value={tokenInput}
                  onChangeText={setTokenInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="https://nour-play.app/...?token=..."
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.focusAccent}
                />

                <Text style={styles.label}>Nouveau mot de passe</Text>
                <TvTextInput
                  style={styles.input}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                  textContentType="newPassword"
                  placeholder="Min. 12 caractères"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.focusAccent}
                />

                <Text style={styles.label}>Confirmer le mot de passe</Text>
                <TvTextInput
                  style={styles.input}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  textContentType="newPassword"
                  placeholder="••••••••••••"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.focusAccent}
                  onSubmitEditing={handleResetPassword}
                />

                <TvFocusable
                  style={[styles.btn, (loading || !tokenInput.trim() || !newPassword || !confirmPassword) && styles.btnDisabled]}
                  focusColor={TV_THEME.gold}
                  onPress={handleResetPassword}
                  disabled={loading || !tokenInput.trim() || !newPassword || !confirmPassword}
                >
                  {loading
                    ? <ActivityIndicator color="#fff" />
                    : <Text style={styles.btnText}>Changer le mot de passe</Text>}
                </TvFocusable>

                <TvFocusable
                  style={styles.linkBtn}
                  focusColor={TV_THEME.focusAccent}
                  onPress={() => { setShowResetForm(false); setError('') }}
                >
                  <Text style={styles.linkText}>Renvoyer un email de réinitialisation</Text>
                </TvFocusable>
              </>
            ) : sent ? (
              <View style={styles.centerBox}>
                <View style={styles.mailCircle}>
                  <Text style={styles.mailIcon}>✉️</Text>
                </View>
                <Text style={styles.cardTitle}>Email envoyé</Text>
                <Text style={styles.descCenter}>
                  Si un compte existe pour <Text style={styles.bold}>{email.trim()}</Text>, vous recevrez un lien de réinitialisation sous quelques minutes. Vérifiez vos spams si nécessaire.
                </Text>

                <TvFocusable
                  style={styles.secondaryBtn}
                  focusColor={TV_THEME.focusAccent}
                  onPress={() => { setShowResetForm(true); setError('') }}
                >
                  <Text style={styles.secondaryBtnText}>J&apos;ai reçu le lien / code</Text>
                </TvFocusable>

                <TvFocusable style={styles.btn} focusColor={TV_THEME.gold} onPress={() => navigation.navigate('Login')}>
                  <Text style={styles.btnText}>Retour à la connexion</Text>
                </TvFocusable>
              </View>
            ) : (
              <>
                <Text style={styles.cardTitle}>Mot de passe oublié</Text>
                <Text style={styles.desc}>
                  Entrez votre adresse email et nous vous enverrons un lien pour réinitialiser votre mot de passe.
                </Text>

                {error ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <Text style={styles.label}>Adresse email</Text>
                <TvTextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  placeholder="vous@exemple.com"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.focusAccent}
                  onSubmitEditing={handleSend}
                />

                <TvFocusable
                  style={[styles.btn, (loading || !email.trim()) && styles.btnDisabled]}
                  focusColor={TV_THEME.gold}
                  onPress={handleSend}
                  disabled={loading || !email.trim()}
                >
                  {loading
                    ? <ActivityIndicator color="#fff" />
                    : <Text style={styles.btnText}>Envoyer le lien</Text>}
                </TvFocusable>

                <TvFocusable
                  style={styles.linkBtn}
                  focusColor={TV_THEME.focusAccent}
                  onPress={() => { setShowResetForm(true); setError('') }}
                >
                  <Text style={styles.linkText}>J&apos;ai déjà un lien ou un code</Text>
                </TvFocusable>

                <TvFocusable style={styles.linkBtn} focusColor={TV_THEME.focusAccent} onPress={() => navigation.navigate('Login')}>
                  <Text style={styles.backText}>Retour à la connexion</Text>
                </TvFocusable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  kav: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  header: { alignItems: 'center', marginBottom: 24 },
  subtitle: { fontSize: 14, color: '#64748b', marginTop: 4, textAlign: 'center' },
  card: {
    backgroundColor: '#fff', borderRadius: 20, padding: 24,
    shadowColor: '#1c90d8', shadowOpacity: 0.08, shadowRadius: 20, shadowOffset: { width: 0, height: 6 }, elevation: 4,
    borderWidth: 1, borderColor: '#f1f5f9',
  },
  centerBox: { alignItems: 'center' },
  mailCircle: {
    width: 60, height: 60, borderRadius: 30, backgroundColor: '#e0f2fe',
    alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  mailIcon: { fontSize: 26 },
  successCircle: {
    width: 60, height: 60, borderRadius: 30, backgroundColor: '#dcfce7',
    alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  successIcon: { fontSize: 28, fontWeight: '700', color: '#16a34a' },
  cardTitle: { fontSize: 20, fontWeight: '700', color: '#111827', marginBottom: 8 },
  desc: { fontSize: 14, color: '#6b7280', lineHeight: 20, marginBottom: 20 },
  descCenter: { fontSize: 14, color: '#6b7280', lineHeight: 20, marginBottom: 20, textAlign: 'center' },
  bold: { fontWeight: '700', color: '#374151' },
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 10, padding: 12, marginBottom: 16 },
  errorText: { color: '#b91c1c', fontSize: 13 },
  label: { fontSize: 13, fontWeight: '500', color: '#374151', marginBottom: 6 },
  input: {
    height: 44, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10,
    paddingHorizontal: 12, fontSize: 15, color: '#111827', marginBottom: 16,
    backgroundColor: '#f9fafb',
  },
  btn: {
    height: 48, backgroundColor: '#1c90d8', borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', width: '100%',
    shadowColor: '#1c90d8', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3,
  },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  secondaryBtn: {
    height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#bae6fd', backgroundColor: '#f0f9ff',
    alignItems: 'center', justifyContent: 'center', width: '100%', marginBottom: 12,
  },
  secondaryBtnText: { color: '#0369a1', fontSize: 14, fontWeight: '600' },
  linkBtn: { marginTop: 14, alignItems: 'center' },
  linkText: { fontSize: 13, fontWeight: '600', color: '#1c90d8' },
  backText: { fontSize: 14, fontWeight: '600', color: '#6b7280' },
})
