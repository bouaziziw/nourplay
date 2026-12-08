import React, { useEffect, useState } from 'react'
import {
  View, Text, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator, Linking,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../navigation/AppNavigator'
import { api } from '../api'
import { Logo } from '../components/Logo'
import { PasswordInput } from '../components/PasswordInput'
import { TvFocusable } from '../components/TvFocusable'
import { TvTextInput } from '../components/TvTextInput'
import { TV_THEME } from '../utils/tv'
import { getAuthErrorMessage, getPasswordStrength, isStrongPassword, isValidEmail } from '../utils/authError'

type Props = NativeStackScreenProps<RootStackParamList, 'Register'>

const APP_WEB_URL = process.env.EXPO_PUBLIC_APP_URL ?? 'https://nour-play.app'
const STRENGTH_COLORS = ['#e5e7eb', '#f87171', '#fbbf24', '#facc15', '#22c55e']
const STRENGTH_LABELS = ['', 'Faible', 'Moyen', 'Bien', 'Fort']

export default function RegisterScreen({ navigation }: Props) {
  const [role, setRole] = useState<'PARENT' | 'TEACHER'>('PARENT')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [emailSent, setEmailSent] = useState(true)
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendError, setResendError] = useState('')

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  const strength = getPasswordStrength(password)

  const handleRegister = async () => {
    const cleanEmail = email.trim().toLowerCase()
    if (!isValidEmail(cleanEmail)) {
      setError('Veuillez saisir une adresse email valide.')
      return
    }
    if (!isStrongPassword(password)) {
      setError('Le mot de passe doit contenir au moins 12 caractères, une majuscule, un chiffre et un caractère spécial (@$!%*?&).')
      return
    }

    setError('')
    setLoading(true)
    try {
      const res = await api.auth.register({ email: cleanEmail, password, role, locale: 'fr' })
      if (typeof res.emailSent === 'boolean') {
        setEmailSent(res.emailSent)
      }
      setDone(true)
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Erreur lors de la création du compte.'))
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    setResending(true)
    setResendError('')
    try {
      await api.auth.resendVerification({ email: email.trim().toLowerCase() })
      setResent(true)
      setResendCooldown(60)
    } catch (e) {
      setResendError(getAuthErrorMessage(e, "Erreur lors de l'envoi de l'email."))
    } finally {
      setResending(false)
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
            {done ? (
              <View style={styles.doneContainer}>
                <View style={styles.successCircle}>
                  <Text style={styles.successIcon}>✓</Text>
                </View>
                <Text style={styles.doneTitle}>Compte créé !</Text>
                {emailSent ? (
                  <Text style={styles.doneText}>
                    Un email de vérification a été envoyé à <Text style={styles.bold}>{email.trim()}</Text>. Vérifiez votre boîte de réception.
                  </Text>
                ) : (
                  <View style={styles.warnBox}>
                    <Text style={styles.warnText}>
                      Votre compte a été créé. Toutefois, l&apos;envoi automatique de l&apos;email a rencontré un délai. Vous pouvez cliquer sur Renvoyer ci-dessous.
                    </Text>
                  </View>
                )}

                <TvFocusable
                  onPress={handleResend}
                  disabled={resending || resendCooldown > 0}
                  focusColor={TV_THEME.focusAccent}
                  style={styles.resendBtn}
                >
                  <Text style={[styles.resendText, (resending || resendCooldown > 0) && styles.disabledText]}>
                    {resending
                      ? 'Envoi en cours…'
                      : resendCooldown > 0
                        ? `Email renvoyé ! Renvoyer dans ${resendCooldown}s`
                        : resent
                          ? 'Renvoyer l’e-mail d’activation'
                          : "Vous n'avez pas reçu l'email ? Renvoyer l'e-mail d'activation"}
                  </Text>
                </TvFocusable>

                {resendError ? <Text style={styles.resendError}>{resendError}</Text> : null}

                <TvFocusable style={styles.btn} focusColor={TV_THEME.gold} onPress={() => navigation.navigate('Login')}>
                  <Text style={styles.btnText}>Retour à la connexion</Text>
                </TvFocusable>
              </View>
            ) : (
              <>
                <Text style={styles.cardTitle}>Créer un compte</Text>

                {error ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <Text style={styles.label}>Je suis</Text>
                <View style={styles.roleRow}>
                  {(['PARENT', 'TEACHER'] as const).map(r => {
                    const active = role === r
                    return (
                      <TvFocusable
                        key={r}
                        style={[styles.roleBtn, active && styles.roleBtnActive]}
                        focusColor={TV_THEME.focusAccent}
                        onPress={() => setRole(r)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.roleBtnText, active && styles.roleBtnTextActive]}>
                          {r === 'PARENT' ? 'Un parent' : 'Un enseignant'}
                        </Text>
                      </TvFocusable>
                    )
                  })}
                </View>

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
                />

                <Text style={styles.label}>Mot de passe</Text>
                <PasswordInput
                  containerStyle={password.length > 0 ? { marginBottom: 8 } : undefined}
                  value={password}
                  onChangeText={setPassword}
                  textContentType="newPassword"
                  placeholder="Min. 12 caractères"
                  placeholderTextColor="#9ca3af"
                  onSubmitEditing={handleRegister}
                />

                {password.length > 0 && (
                  <View style={styles.strengthWrap}>
                    <View style={styles.strengthBars}>
                      {[1, 2, 3, 4].map(i => (
                        <View
                          key={i}
                          style={[
                            styles.strengthBar,
                            { backgroundColor: i <= strength ? STRENGTH_COLORS[strength] : '#e5e7eb' },
                          ]}
                        />
                      ))}
                    </View>
                    <Text style={styles.strengthHint}>
                      {STRENGTH_LABELS[strength]} — min. 12 caractères, 1 majuscule, 1 chiffre, 1 spécial (@$!%*?&)
                    </Text>
                  </View>
                )}

                <Text style={styles.legalText}>
                  En créant un compte, vous acceptez nos{' '}
                  <Text style={styles.legalLink} onPress={() => void Linking.openURL(`${APP_WEB_URL}/fr/legal/cgu`)}>
                    CGU
                  </Text>{' '}
                  et notre{' '}
                  <Text style={styles.legalLink} onPress={() => void Linking.openURL(`${APP_WEB_URL}/fr/legal/privacy`)}>
                    politique de confidentialité
                  </Text>
                  .
                </Text>

                <TvFocusable
                  style={[styles.btn, (loading || !email.trim() || !password) && styles.btnDisabled]}
                  focusColor={TV_THEME.gold}
                  onPress={handleRegister}
                  disabled={loading || !email.trim() || !password}
                >
                  {loading
                    ? <ActivityIndicator color="#fff" />
                    : <Text style={styles.btnText}>Créer un compte</Text>}
                </TvFocusable>

                <View style={styles.footerRow}>
                  <Text style={styles.footerText}>Déjà un compte ? </Text>
                  <TvFocusable focusColor={TV_THEME.focusAccent} onPress={() => navigation.navigate('Login')}>
                    <Text style={styles.footerLink}>Se connecter</Text>
                  </TvFocusable>
                </View>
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
  cardTitle: { fontSize: 20, fontWeight: '700', color: '#111827', marginBottom: 20 },
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 10, padding: 12, marginBottom: 16 },
  errorText: { color: '#b91c1c', fontSize: 13 },
  label: { fontSize: 13, fontWeight: '500', color: '#374151', marginBottom: 6 },
  roleRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  roleBtn: {
    flex: 1, height: 42, borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb',
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff',
  },
  roleBtnActive: { borderColor: '#1c90d8', backgroundColor: '#f0f9ff' },
  roleBtnText: { fontSize: 14, fontWeight: '600', color: '#4b5563' },
  roleBtnTextActive: { color: '#075985' },
  input: {
    height: 44, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10,
    paddingHorizontal: 12, fontSize: 15, color: '#111827', marginBottom: 16,
    backgroundColor: '#f9fafb',
  },
  strengthWrap: { marginBottom: 14 },
  strengthBars: { flexDirection: 'row', gap: 4, marginBottom: 6 },
  strengthBar: { flex: 1, height: 4, borderRadius: 2 },
  strengthHint: { fontSize: 11, color: '#6b7280', lineHeight: 15 },
  legalText: { fontSize: 12, color: '#9ca3af', lineHeight: 17, marginBottom: 16 },
  legalLink: { color: '#6b7280', textDecorationLine: 'underline' },
  btn: {
    height: 48, backgroundColor: '#1c90d8', borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', width: '100%',
    shadowColor: '#1c90d8', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3,
  },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 18 },
  footerText: { fontSize: 14, color: '#6b7280' },
  footerLink: { fontSize: 14, color: '#1c90d8', fontWeight: '600' },
  doneContainer: { alignItems: 'center' },
  successCircle: {
    width: 60, height: 60, borderRadius: 30, backgroundColor: '#dcfce7',
    alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  successIcon: { fontSize: 28, fontWeight: '700', color: '#16a34a' },
  doneTitle: { fontSize: 20, fontWeight: '700', color: '#111827', marginBottom: 10 },
  doneText: { fontSize: 14, color: '#6b7280', textAlign: 'center', lineHeight: 20, marginBottom: 16 },
  bold: { fontWeight: '700', color: '#374151' },
  warnBox: { backgroundColor: '#fffbeb', borderRadius: 12, padding: 12, marginBottom: 16 },
  warnText: { fontSize: 13, color: '#b45309', textAlign: 'center', lineHeight: 18 },
  resendBtn: { marginBottom: 18, paddingVertical: 6 },
  resendText: { fontSize: 13, fontWeight: '600', color: '#1c90d8', textAlign: 'center' },
  disabledText: { opacity: 0.5 },
  resendError: { fontSize: 12, color: '#dc2626', marginBottom: 12, textAlign: 'center' },
})
