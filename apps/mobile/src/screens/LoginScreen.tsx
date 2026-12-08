import React, { useContext, useEffect, useState } from 'react'
import {
  View, Text, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../hooks/useAuth'
import { api, ApiError } from '../api'
import type { RootStackParamList } from '../navigation/AppNavigator'
import { Logo } from '../components/Logo'
import { PasswordInput } from '../components/PasswordInput'
import { TvFocusable } from '../components/TvFocusable'
import { TvTextInput } from '../components/TvTextInput'
import { TV_OVERSCAN, TV_THEME, useIsTV } from '../utils/tv'
import { getAuthErrorMessage } from '../utils/authError'

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>

export default function LoginScreen({ navigation }: Props) {
  const auth = useContext(AuthContext)
  const isTV = useIsTV()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [accountPending, setAccountPending] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendMessage, setResendMessage] = useState('')

  useEffect(() => {
    if (resendCooldown <= 0) return
    const t = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(t)
  }, [resendCooldown])

  const handleLogin = async () => {
    if (!auth || loading || !email.trim() || !password) return
    setError('')
    setAccountPending(false)
    setResendMessage('')
    setLoading(true)
    try {
      const result = await auth.login(email.trim(), password)
      if (result.requiresTwoFactor && result.userId) {
        navigation.replace('TwoFactor', { userId: result.userId })
      }
    } catch (e) {
      const msg = getAuthErrorMessage(e)
      setError(msg)
      if (e instanceof ApiError && e.status === 403 && msg.toLowerCase().includes('activation')) {
        setAccountPending(true)
      }
    } finally {
      setLoading(false)
    }
  }

  const handleResendActivation = async () => {
    if (!email.trim() || resending || resendCooldown > 0) return
    setResending(true)
    setResendMessage('')
    try {
      await api.auth.resendVerification({ email: email.trim().toLowerCase() })
      setResendMessage('Un nouvel e-mail d’activation vient d’être envoyé.')
      setResendCooldown(60)
    } catch (e) {
      setResendMessage(getAuthErrorMessage(e, 'Impossible de renvoyer l’e-mail d’activation.'))
    } finally {
      setResending(false)
    }
  }

  return (
    <SafeAreaView style={[styles.safe, isTV && styles.tvSafe]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kav}>
        <ScrollView
          contentContainerStyle={[styles.scroll, isTV && styles.tvScroll]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Logo size="lg" dark={isTV} style={{ marginBottom: 12 }} />
            <Text style={[styles.subtitle, isTV && styles.tvSubtitle]}>
              La plateforme vidéo sécurisée pour vos enfants
            </Text>
          </View>

          <View style={[styles.card, isTV && styles.tvCard]}>
            <Text style={[styles.cardTitle, isTV && styles.tvCardTitle]}>Connexion</Text>

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
                {accountPending ? (
                  <View style={styles.resendWrap}>
                    <TvFocusable
                      onPress={() => { void handleResendActivation() }}
                      disabled={resending || resendCooldown > 0}
                    >
                      <Text style={[styles.resendLink, (resending || resendCooldown > 0) && styles.btnDisabled]}>
                        {resending
                          ? 'Envoi en cours…'
                          : resendCooldown > 0
                            ? `Renvoyer l’e-mail d’activation (${resendCooldown}s)`
                            : 'Renvoyer l’e-mail d’activation'}
                      </Text>
                    </TvFocusable>
                    {resendMessage ? <Text style={styles.resendMsg}>{resendMessage}</Text> : null}
                  </View>
                ) : null}
              </View>
            ) : null}

            <Text style={[styles.label, isTV && styles.tvLabel]}>Adresse email</Text>
            <TvTextInput
              style={[styles.input, isTV && styles.tvInput]}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              returnKeyType="next"
              placeholder="vous@exemple.com"
              placeholderTextColor={isTV ? '#64748b' : '#9ca3af'}
              focusColor={TV_THEME.focusAccent}
            />

            <View style={styles.passwordHeader}>
              <Text style={[styles.passwordLabel, isTV && styles.tvLabel]}>Mot de passe</Text>
              <TvFocusable
                onPress={() => navigation.navigate('ForgotPassword', { email: email.trim() || undefined })}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.linkFocusPad}
              >
                <Text style={styles.forgotLink}>Mot de passe oublié ?</Text>
              </TvFocusable>
            </View>
            <PasswordInput
              value={password}
              onChangeText={setPassword}
              textContentType="password"
              returnKeyType="done"
              placeholder="••••••••"
              placeholderTextColor="#9ca3af"
              onSubmitEditing={handleLogin}
            />

            <TvFocusable
              style={[styles.btn, (loading || !email.trim() || !password) && styles.btnDisabled]}
              focusColor={TV_THEME.gold}
              onPress={handleLogin}
              disabled={loading || !email.trim() || !password}
              hasTVPreferredFocus={isTV && Boolean(email.trim() && password)}
            >
              {loading
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.btnText}>Se connecter</Text>
              }
            </TvFocusable>

            <TvFocusable
              style={styles.magicLinkBtn}
              focusColor={TV_THEME.focusAccent}
              onPress={() => navigation.navigate('MagicLink', { email: email.trim() || undefined })}
              hasTVPreferredFocus={isTV && !email.trim()}
            >
              <Text style={styles.magicLinkText}>Connexion sans mot de passe (lien email)</Text>
            </TvFocusable>

            <View style={styles.registerRow}>
              <Text style={[styles.registerPrompt, isTV && { color: TV_THEME.textMuted }]}>
                Pas encore de compte ?{' '}
              </Text>
              <TvFocusable onPress={() => navigation.navigate('Register')} focusColor={TV_THEME.focusAccent} style={styles.linkFocusPad}>
                <Text style={styles.registerLink}>Créer un compte</Text>
              </TvFocusable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  tvSafe: { backgroundColor: TV_THEME.bg },
  kav: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  tvScroll: {
    paddingHorizontal: TV_OVERSCAN.horizontal,
    paddingVertical: TV_OVERSCAN.vertical,
    alignItems: 'center',
  },
  header: { alignItems: 'center', marginBottom: 28 },
  subtitle: { fontSize: 14, color: '#64748b', marginTop: 4, textAlign: 'center' },
  tvSubtitle: { color: TV_THEME.textSecondary, fontSize: 16 },
  card: {
    backgroundColor: '#fff', borderRadius: 20, padding: 24,
    shadowColor: '#1c90d8', shadowOpacity: 0.08, shadowRadius: 20, shadowOffset: { width: 0, height: 6 }, elevation: 4,
    borderWidth: 1, borderColor: '#f1f5f9',
  },
  tvCard: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: TV_THEME.bgElevated,
    borderColor: TV_THEME.borderStrong,
  },
  linkFocusPad: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  cardTitle: { fontSize: 20, fontWeight: '700', color: '#111827', marginBottom: 20 },
  tvCardTitle: { color: TV_THEME.textPrimary, fontSize: 24 },
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 10, padding: 12, marginBottom: 16 },
  errorText: { color: '#b91c1c', fontSize: 13 },
  resendWrap: { marginTop: 8 },
  resendLink: { color: '#1c90d8', fontSize: 13, fontWeight: '700' },
  resendMsg: { color: '#374151', fontSize: 12, marginTop: 4 },
  label: { fontSize: 13, fontWeight: '500', color: '#374151', marginBottom: 6 },
  tvLabel: { color: TV_THEME.textSecondary, fontSize: 14 },
  passwordHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6,
  },
  passwordLabel: { fontSize: 13, fontWeight: '500', color: '#374151' },
  forgotLink: { fontSize: 12, fontWeight: '600', color: '#1c90d8' },
  input: {
    height: 44, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10,
    paddingHorizontal: 12, fontSize: 15, color: '#111827', marginBottom: 16,
    backgroundColor: '#f9fafb',
  },
  tvInput: {
    backgroundColor: TV_THEME.surface,
    borderColor: TV_THEME.borderStrong,
    color: TV_THEME.textPrimary,
    height: 50,
    fontSize: 16,
  },
  btn: {
    height: 48, backgroundColor: '#1c90d8', borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', marginTop: 4,
    shadowColor: '#1c90d8', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3,
  },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  magicLinkBtn: { marginTop: 14, alignItems: 'center', paddingVertical: 4 },
  magicLinkText: { fontSize: 14, fontWeight: '600', color: '#1c90d8', textAlign: 'center' },
  registerRow: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', marginTop: 10,
  },
  registerPrompt: { fontSize: 14, color: '#6b7280' },
  registerLink: { fontSize: 14, fontWeight: '600', color: '#1c90d8' },
})
