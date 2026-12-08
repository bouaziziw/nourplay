import React, { useContext, useState } from 'react'
import {
  View, Text, StyleSheet, ActivityIndicator,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../hooks/useAuth'
import { TvFocusable } from '../components/TvFocusable'
import { TvTextInput } from '../components/TvTextInput'
import { TV_THEME, useIsTV } from '../utils/tv'
import type { RootStackParamList } from '../navigation/AppNavigator'
import { getAuthErrorMessage } from '../utils/authError'

type Props = NativeStackScreenProps<RootStackParamList, 'TwoFactor'>

export default function TwoFactorScreen({ route, navigation }: Props) {
  const auth = useContext(AuthContext)
  const isTV = useIsTV()
  const { userId } = route.params
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleVerify = async () => {
    if (!auth || loading || code.length < 6) return
    setError('')
    setLoading(true)
    try {
      await auth.loginWith2fa(userId, code)
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de contacter le serveur. Vérifiez votre connexion.'))
      setCode('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.title}>Vérification en 2 étapes</Text>
        <Text style={styles.desc}>
          Entrez le code à 6 chiffres généré par votre application d&apos;authentification.
        </Text>

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <TvTextInput
          style={styles.codeInput}
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          maxLength={6}
          textAlign="center"
          placeholder="000000"
          placeholderTextColor="#9ca3af"
          autoFocus
          focusColor={TV_THEME.focusAccent}
          onSubmitEditing={handleVerify}
        />

        <TvFocusable
          style={[styles.btn, (loading || code.length < 6) && styles.btnDisabled]}
          focusColor={TV_THEME.gold}
          onPress={handleVerify}
          disabled={loading || code.length < 6}
        >
          {loading
            ? <ActivityIndicator color="#fff" />
            : <Text style={styles.btnText}>Vérifier</Text>
          }
        </TvFocusable>

        <TvFocusable
          style={styles.backBtn}
          focusColor={TV_THEME.focusAccent}
          onPress={() => navigation.replace('Login')}
        >
          <Text style={[styles.backText, isTV && { color: TV_THEME.textSecondary }]}>Retour à la connexion</Text>
        </TvFocusable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  container: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#ffffff' },
  title: { fontSize: 22, fontWeight: '700', color: '#0f172a', textAlign: 'center', marginBottom: 10 },
  desc: { fontSize: 14, color: '#6b7280', textAlign: 'center', marginBottom: 28, lineHeight: 20 },
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 10, padding: 12, marginBottom: 16 },
  errorText: { color: '#b91c1c', fontSize: 13, textAlign: 'center' },
  codeInput: {
    height: 64, borderWidth: 2, borderColor: '#1c90d8', borderRadius: 14,
    fontSize: 28, fontWeight: '700', color: '#0f172a', marginBottom: 24, letterSpacing: 8,
  },
  btn: {
    height: 48, backgroundColor: '#1c90d8', borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  btnDisabled: { opacity: 0.5 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  backBtn: { marginTop: 18, alignItems: 'center' },
  backText: { color: '#6b7280', fontSize: 14, fontWeight: '600' },
})
