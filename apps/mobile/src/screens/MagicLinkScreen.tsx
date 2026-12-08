import React, { useContext, useEffect, useState } from 'react'
import {
  View, Text, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../navigation/AppNavigator'
import { AuthContext } from '../hooks/useAuth'
import { api } from '../api'
import { Logo } from '../components/Logo'
import { TvFocusable } from '../components/TvFocusable'
import { TvTextInput } from '../components/TvTextInput'
import { TV_THEME } from '../utils/tv'
import { extractTokenFromInput, getAuthErrorMessage, isValidEmail } from '../utils/authError'

type Props = NativeStackScreenProps<RootStackParamList, 'MagicLink'>

export default function MagicLinkScreen({ navigation, route }: Props) {
  const auth = useContext(AuthContext)
  const [email, setEmail] = useState(route.params?.email ?? '')
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [error, setError] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [tokenInput, setTokenInput] = useState('')

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setInterval(() => {
      setCooldown(prev => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldown])

  const handleRequestLink = async () => {
    if (cooldown > 0) return
    const cleanEmail = email.trim().toLowerCase()
    if (!isValidEmail(cleanEmail)) {
      setError('Veuillez saisir une adresse email valide.')
      return
    }
    setError('')
    setLoading(true)
    try {
      await api.auth.requestMagicLink(cleanEmail)
      setSent(true)
      setCooldown(60)
    } catch (e) {
      setError(getAuthErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  const handleVerifyToken = async () => {
    if (!auth || verifying) return
    const token = extractTokenFromInput(tokenInput)
    if (!token) {
      setError('Collez le lien complet reçu par email ou le token de connexion.')
      return
    }
    setError('')
    setVerifying(true)
    try {
      await auth.loginWithMagicLink(token)
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Lien invalide ou expiré.'))
    } finally {
      setVerifying(false)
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
            {sent ? (
              <>
                <View style={styles.mailCircle}>
                  <Text style={styles.mailIcon}>✉️</Text>
                </View>
                <Text style={styles.cardTitle}>Vérifiez votre boîte mail</Text>
                <Text style={styles.desc}>
                  Un lien de connexion valable <Text style={styles.bold}>15 minutes</Text> a été envoyé à{' '}
                  <Text style={styles.bold}>{email.trim()}</Text>.
                </Text>

                {error ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <Text style={styles.label}>Collez le lien ou le token reçu pour vous connecter ici</Text>
                <TvTextInput
                  style={styles.input}
                  value={tokenInput}
                  onChangeText={setTokenInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="https://nour-play.app/...?token=..."
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.focusAccent}
                  onSubmitEditing={handleVerifyToken}
                />

                <TvFocusable
                  style={[styles.btn, (verifying || !tokenInput.trim()) && styles.btnDisabled]}
                  focusColor={TV_THEME.gold}
                  onPress={handleVerifyToken}
                  disabled={verifying || !tokenInput.trim()}
                >
                  {verifying
                    ? <ActivityIndicator color="#fff" />
                    : <Text style={styles.btnText}>Valider et se connecter</Text>}
                </TvFocusable>

                <View style={styles.resendRow}>
                  <Text style={styles.resendLabel}>Pas reçu ? </Text>
                  {cooldown > 0 ? (
                    <Text style={styles.cooldownText}>Renvoyer dans {cooldown}s</Text>
                  ) : (
                    <TvFocusable focusColor={TV_THEME.focusAccent} onPress={() => { setSent(false); setError('') }}>
                      <Text style={styles.linkText}>Renvoyer le lien</Text>
                    </TvFocusable>
                  )}
                </View>

                <TvFocusable style={styles.backBtn} focusColor={TV_THEME.focusAccent} onPress={() => navigation.navigate('Login')}>
                  <Text style={styles.backText}>Connexion classique</Text>
                </TvFocusable>
              </>
            ) : (
              <>
                <Text style={styles.cardTitle}>Connexion sans mot de passe</Text>
                <Text style={styles.desc}>
                  Entrez votre email et nous vous enverrons un lien pour vous connecter instantanément.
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
                  onSubmitEditing={handleRequestLink}
                />

                <TvFocusable
                  style={[styles.btn, (loading || !email.trim()) && styles.btnDisabled]}
                  focusColor={TV_THEME.gold}
                  onPress={handleRequestLink}
                  disabled={loading || !email.trim()}
                >
                  {loading
                    ? <ActivityIndicator color="#fff" />
                    : <Text style={styles.btnText}>Envoyer le lien de connexion</Text>}
                </TvFocusable>

                <View style={styles.footerRow}>
                  <Text style={styles.footerText}>Vous préférez le mot de passe ? </Text>
                  <TvFocusable focusColor={TV_THEME.focusAccent} onPress={() => navigation.navigate('Login')}>
                    <Text style={styles.linkText}>Connexion classique</Text>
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
  mailCircle: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: '#e0f2fe',
    alignItems: 'center', justifyContent: 'center', marginBottom: 14,
  },
  mailIcon: { fontSize: 24 },
  cardTitle: { fontSize: 20, fontWeight: '700', color: '#111827', marginBottom: 8 },
  desc: { fontSize: 14, color: '#6b7280', lineHeight: 20, marginBottom: 20 },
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
  resendRow: { flexDirection: 'row', alignItems: 'center', marginTop: 16, justifyContent: 'center' },
  resendLabel: { fontSize: 13, color: '#6b7280' },
  cooldownText: { fontSize: 13, color: '#9ca3af' },
  linkText: { fontSize: 13, fontWeight: '600', color: '#1c90d8' },
  footerRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', marginTop: 18 },
  footerText: { fontSize: 13, color: '#6b7280' },
  backBtn: { marginTop: 14, alignItems: 'center' },
  backText: { fontSize: 14, fontWeight: '600', color: '#6b7280' },
})
