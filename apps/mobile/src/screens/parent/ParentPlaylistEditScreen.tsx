import React, { useCallback, useContext, useEffect, useState } from 'react'
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { api } from '../../api'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { getAuthErrorMessage } from '../../utils/authError'

type Props = NativeStackScreenProps<RootStackParamList, 'ParentPlaylistEdit'>

const VISIBILITY_OPTIONS: Array<{ value: 'PRIVATE' | 'SHARED_USERS' | 'SHARED_LINK'; label: string }> = [
  { value: 'PRIVATE', label: '🔒 Privée' },
  { value: 'SHARED_USERS', label: '👥 Partagée' },
  { value: 'SHARED_LINK', label: '🔗 Lien public' },
]

const AGE_GROUPS = [
  { value: 'AGE_0_3', label: '0–3' },
  { value: 'AGE_4_6', label: '4–6' },
  { value: 'AGE_7_9', label: '7–9' },
  { value: 'AGE_10_12', label: '10–12' },
  { value: 'AGE_13_15', label: '13–15' },
]

const LANGUAGES = [
  { value: 'fr', label: 'FR' },
  { value: 'en', label: 'EN' },
  { value: 'ar', label: 'AR' },
  { value: 'es', label: 'ES' },
]

export default function ParentPlaylistEditScreen({ route, navigation }: Props) {
  const playlistId = route.params?.playlistId
  const isEditing = Boolean(playlistId)
  const auth = useContext(AuthContext)

  const [loading, setLoading] = useState(isEditing)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  const [name, setName] = useState(route.params?.playlistName ?? '')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<'PRIVATE' | 'SHARED_USERS' | 'SHARED_LINK'>('PRIVATE')
  const [targetAgeGroup, setTargetAgeGroup] = useState<string[]>([])
  const [languages, setLanguages] = useState<string[]>(['fr'])

  const loadPlaylist = useCallback(async () => {
    if (!auth?.token || !playlistId) return
    setLoading(true)
    setError('')
    try {
      const pl = await api.playlists.getById(auth.token, playlistId)
      setName(pl.name)
      setDescription(pl.description ?? '')
      if (pl.visibility === 'SHARED_USERS' || pl.visibility === 'SHARED_LINK' || pl.visibility === 'PRIVATE') {
        setVisibility(pl.visibility)
      }
      setTargetAgeGroup(pl.targetAgeGroup ?? [])
      setLanguages(pl.languages?.length ? pl.languages : ['fr'])
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de charger la playlist.'))
    } finally {
      setLoading(false)
    }
  }, [auth?.token, playlistId])

  useEffect(() => {
    if (isEditing) {
      void loadPlaylist()
    }
  }, [isEditing, loadPlaylist])

  const toggleItem = (list: string[], setList: (next: string[]) => void, value: string) => {
    setList(list.includes(value) ? list.filter(v => v !== value) : [...list, value])
  }

  const handleSave = async () => {
    if (!auth?.token || saving) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Le nom de la playlist est obligatoire.')
      return
    }
    setError('')
    setSaving(true)
    try {
      const payload = {
        name: trimmed,
        description: description.trim() || undefined,
        visibility,
        targetAgeGroup: targetAgeGroup.length ? targetAgeGroup : undefined,
        languages: languages.length ? languages : undefined,
      }
      if (isEditing && playlistId) {
        await api.playlists.update(auth.token, playlistId, payload)
      } else {
        await api.playlists.create(auth.token, payload)
      }
      navigation.goBack()
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible d’enregistrer la playlist.'))
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = () => {
    if (!playlistId || deleting) return
    Alert.alert(
      'Supprimer la playlist',
      `Voulez-vous vraiment supprimer « ${name.trim() || 'cette playlist'} » ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              if (!auth?.token) return
              setDeleting(true)
              setError('')
              try {
                await api.playlists.delete(auth.token, playlistId)
                navigation.popTo('ParentTabs')
              } catch (e) {
                setError(getAuthErrorMessage(e, 'Impossible de supprimer la playlist.'))
              } finally {
                setDeleting(false)
              }
            })()
          },
        },
      ],
    )
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1c90d8" />
      </View>
    )
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kav}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Détails de la playlist</Text>

            <Text style={styles.label}>Nom</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              maxLength={100}
              placeholder="Ex : Histoires du soir"
              placeholderTextColor="#9ca3af"
            />

            <Text style={styles.label}>Description (optionnelle)</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={description}
              onChangeText={setDescription}
              maxLength={500}
              multiline
              numberOfLines={3}
              placeholder="Courte description..."
              placeholderTextColor="#9ca3af"
            />

            <Text style={styles.label}>Visibilité</Text>
            <View style={styles.chipRow}>
              {VISIBILITY_OPTIONS.map(opt => {
                const active = visibility === opt.value
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setVisibility(opt.value)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt.label}</Text>
                  </TouchableOpacity>
                )
              })}
            </View>

            <Text style={styles.label}>Tranches d&apos;âge ciblées</Text>
            <View style={styles.chipRow}>
              {AGE_GROUPS.map(g => {
                const active = targetAgeGroup.includes(g.value)
                return (
                  <TouchableOpacity
                    key={g.value}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => toggleItem(targetAgeGroup, setTargetAgeGroup, g.value)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{g.label} ans</Text>
                  </TouchableOpacity>
                )
              })}
            </View>

            <Text style={styles.label}>Langues</Text>
            <View style={styles.chipRow}>
              {LANGUAGES.map(l => {
                const active = languages.includes(l.value)
                return (
                  <TouchableOpacity
                    key={l.value}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => toggleItem(languages, setLanguages, l.value)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{l.label}</Text>
                  </TouchableOpacity>
                )
              })}
            </View>

            <TouchableOpacity
              style={[styles.primaryBtn, saving && styles.disabledBtn]}
              onPress={handleSave}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.primaryBtnText}>{isEditing ? 'Enregistrer' : 'Créer la playlist'}</Text>}
            </TouchableOpacity>
          </View>

          {isEditing && (
            <View style={styles.dangerCard}>
              <Text style={styles.dangerTitle}>Supprimer la playlist</Text>
              <Text style={styles.dangerDesc}>Cette action est irréversible.</Text>
              <TouchableOpacity
                style={[styles.deleteBtn, deleting && styles.disabledBtn]}
                onPress={confirmDelete}
                disabled={deleting}
                activeOpacity={0.85}
              >
                {deleting
                  ? <ActivityIndicator color="#dc2626" />
                  : <Text style={styles.deleteBtnText}>🗑️ Supprimer cette playlist</Text>}
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  kav: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc' },
  scroll: { padding: 16, paddingBottom: 32, gap: 16 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155', marginBottom: 6 },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
    marginBottom: 14,
  },
  textArea: { height: 84, paddingTop: 10, textAlignVertical: 'top' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    minHeight: 38,
    justifyContent: 'center',
  },
  chipActive: { borderColor: '#1c90d8', backgroundColor: '#e0f2fe' },
  chipText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  chipTextActive: { color: '#0369a1', fontWeight: '700' },
  primaryBtn: {
    height: 48,
    backgroundColor: '#1c90d8',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  dangerCard: {
    backgroundColor: '#fff5f5',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  dangerTitle: { fontSize: 15, fontWeight: '800', color: '#991b1b', marginBottom: 4 },
  dangerDesc: { fontSize: 13, color: '#b91c1c', marginBottom: 14 },
  deleteBtn: {
    height: 46,
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: { color: '#dc2626', fontSize: 14, fontWeight: '700' },
  disabledBtn: { opacity: 0.55 },
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: '#fecaca' },
  errorText: { color: '#b91c1c', fontSize: 13, fontWeight: '600' },
})
