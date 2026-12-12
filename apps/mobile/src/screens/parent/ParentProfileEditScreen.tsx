import React, { useCallback, useContext, useEffect, useState } from 'react'
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Switch, Text, View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { ChildSessionContext } from '../../hooks/useChildSession'
import { api, AccountLimits, VideoFavorite, WatchHistoryItem } from '../../api'
import { isProfileLimitReached } from '../../utils/accountLimits'
import { TvFocusable } from '../../components/TvFocusable'
import { TvTextInput } from '../../components/TvTextInput'
import { TV_THEME } from '../../utils/tv'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { getAuthErrorMessage } from '../../utils/authError'

type Props = NativeStackScreenProps<RootStackParamList, 'ParentProfileEdit'>

const AGE_GROUPS = [
  { value: 'AGE_0_3', label: '0–3 ans' },
  { value: 'AGE_4_6', label: '4–6 ans' },
  { value: 'AGE_7_9', label: '7–9 ans' },
  { value: 'AGE_10_12', label: '10–12 ans' },
  { value: 'AGE_13_15', label: '13–15 ans' },
]

const PIN_REGEX = /^\d{4,6}$/

export default function ParentProfileEditScreen({ route, navigation }: Props) {
  const profileId = route.params?.profileId
  const isEditing = Boolean(profileId)
  const fromPlaylist = Boolean(route.params?.fromPlaylist)
  const auth = useContext(AuthContext)
  const childCtx = useContext(ChildSessionContext)

  // Free plan: 2 profiles. The server enforces it; this only disables the button with a clear message.
  const [limits, setLimits] = useState<AccountLimits | null>(null)
  useEffect(() => {
    if (isEditing || !auth?.token) return
    api.users.getLimits(auth.token).then(setLimits).catch(() => {})
  }, [isEditing, auth?.token])
  const profileLimitReached = !isEditing && isProfileLimitReached(limits)

  const [loading, setLoading] = useState(isEditing)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [blockingLoading, setBlockingLoading] = useState(false)
  const [reactivating, setReactivating] = useState(false)
  const [history, setHistory] = useState<WatchHistoryItem[]>([])
  const [favorites, setFavorites] = useState<VideoFavorite[]>([])
  const [clearingHistory, setClearingHistory] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  const [displayName, setDisplayName] = useState(route.params?.displayName ?? '')
  const [ageGroup, setAgeGroup] = useState('AGE_4_6')
  const [isViewingBlocked, setIsViewingBlocked] = useState(false)
  const [searchDisabled, setSearchDisabled] = useState(false)
  const [bedtimeStart, setBedtimeStart] = useState('')
  const [bedtimeEnd, setBedtimeEnd] = useState('')
  const [breakIntervalMin, setBreakIntervalMin] = useState('')
  const [breakDurationMin, setBreakDurationMin] = useState('')
  const [blocks, setBlocks] = useState<Array<{ id: string; type: string; value: string }>>([])
  const [newBlockType, setNewBlockType] = useState('KEYWORD_BLACKLIST')
  const [newBlockValue, setNewBlockValue] = useState('')
  const [timerEnabled, setTimerEnabled] = useState(false)
  const [dailyLimitMin, setDailyLimitMin] = useState('')
  const [sessionLimitMin, setSessionLimitMin] = useState('')

  // Creation PIN fields
  const [pin, setPin] = useState('')
  const [pinConfirm, setPinConfirm] = useState('')

  // Edit PIN fields
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmNewPin, setConfirmNewPin] = useState('')
  const [pinSaving, setPinSaving] = useState(false)
  const [pinError, setPinError] = useState('')
  const [pinSuccess, setPinSuccess] = useState('')

  const loadProfile = useCallback(async () => {
    if (!auth?.token || !profileId) return
    setLoading(true)
    setError('')
    try {
      const p = await api.users.getProfile(auth.token, profileId)
      setDisplayName(p.displayName)
      setAgeGroup(p.ageGroup)
      setIsViewingBlocked(Boolean(p.isViewingBlocked))
      setSearchDisabled(Boolean(p.searchDisabled))
      setBedtimeStart(p.bedtimeStart ?? '')
      setBedtimeEnd(p.bedtimeEnd ?? '')
      setBreakIntervalMin(p.breakIntervalMin ? String(p.breakIntervalMin) : '')
      setBreakDurationMin(p.breakDurationMin ? String(p.breakDurationMin) : '')
      const hasLimits = Boolean(p.dailyLimitMin || p.sessionLimitMin)
      setTimerEnabled(hasLimits)
      setDailyLimitMin(p.dailyLimitMin ? String(p.dailyLimitMin) : '')
      setSessionLimitMin(p.sessionLimitMin ? String(p.sessionLimitMin) : '')
      void Promise.all([
        api.users.getWatchHistory(auth.token, profileId, 15).then(setHistory).catch(() => {}),
        api.favorites.list(auth.token, profileId).then(setFavorites).catch(() => {}),
        api.users.getBlocks(auth.token, profileId).then(setBlocks).catch(() => {}),
      ])
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de charger ce profil.'))
    } finally {
      setLoading(false)
    }
  }, [auth?.token, profileId])

  useEffect(() => {
    if (isEditing) {
      void loadProfile()
    }
  }, [isEditing, loadProfile])

  const parseOptionalMinutes = (raw: string, max: number, label: string): number | undefined => {
    const trimmed = raw.trim()
    if (!trimmed) return undefined
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
      throw new Error(`${label} doit être un nombre entier entre 1 et ${max} minutes.`)
    }
    return parsed
  }

  const handleSave = async () => {
    if (!auth?.token || saving) return
    const trimmedName = displayName.trim()
    if (trimmedName.length < 1 || trimmedName.length > 30) {
      setError('Le prénom doit contenir entre 1 et 30 caractères.')
      return
    }

    let parsedDaily: number | undefined
    let parsedSession: number | undefined
    try {
      if (timerEnabled) {
        parsedDaily = parseOptionalMinutes(dailyLimitMin, 480, 'La limite quotidienne')
        parsedSession = parseOptionalMinutes(sessionLimitMin, 120, 'La limite par session')
      }
    } catch (validationErr) {
      setError(validationErr instanceof Error ? validationErr.message : 'Valeurs invalides.')
      return
    }

    if (!isEditing) {
      if (!PIN_REGEX.test(pin)) {
        setError('Le code PIN doit contenir entre 4 et 6 chiffres.')
        return
      }
      if (pin !== pinConfirm) {
        setError('Les deux codes PIN ne correspondent pas.')
        return
      }
    }

    setError('')
    setSavedMsg('')
    setSaving(true)
    try {
      if (isEditing && profileId) {
        await api.users.updateProfile(auth.token, profileId, {
          displayName: trimmedName,
          ageGroup,
          searchDisabled,
          bedtimeStart: bedtimeStart.trim() || null,
          bedtimeEnd: bedtimeEnd.trim() || null,
          breakIntervalMin: breakIntervalMin.trim() ? Number(breakIntervalMin) : null,
          breakDurationMin: breakDurationMin.trim() ? Number(breakDurationMin) : null,
          ...(timerEnabled && parsedDaily !== undefined ? { dailyLimitMin: parsedDaily } : {}),
          ...(timerEnabled && parsedSession !== undefined ? { sessionLimitMin: parsedSession } : {}),
        })
        if (!timerEnabled) {
          await api.users.disableTimer(auth.token, profileId)
        }
        setSavedMsg('Profil mis à jour avec succès.')
      } else {
        await api.users.createProfile(auth.token, {
          displayName: trimmedName,
          ageGroup,
          pin,
          searchDisabled,
          ...(bedtimeStart.trim() ? { bedtimeStart: bedtimeStart.trim() } : {}),
          ...(bedtimeEnd.trim() ? { bedtimeEnd: bedtimeEnd.trim() } : {}),
          ...(breakIntervalMin.trim() ? { breakIntervalMin: Number(breakIntervalMin) } : {}),
          ...(breakDurationMin.trim() ? { breakDurationMin: Number(breakDurationMin) } : {}),
          ...(timerEnabled && parsedDaily !== undefined ? { dailyLimitMin: parsedDaily } : {}),
          ...(timerEnabled && parsedSession !== undefined ? { sessionLimitMin: parsedSession } : {}),
        })
        // Coming from "new playlist" with no profile: go straight back to create that playlist.
        if (fromPlaylist) navigation.replace('ParentPlaylistEdit')
        else navigation.goBack()
      }
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible d’enregistrer le profil.'))
    } finally {
      setSaving(false)
    }
  }

  const handleToggleViewingBlock = async () => {
    if (!auth?.token || !profileId || blockingLoading) return
    setBlockingLoading(true)
    setError('')
    try {
      const nextBlocked = !isViewingBlocked
      await api.users.setViewingBlocked(auth.token, profileId, nextBlocked)
      setIsViewingBlocked(nextBlocked)
      setSavedMsg(nextBlocked ? 'Visionnage bloqué pour ce profil.' : 'Visionnage autorisé pour ce profil.')
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de modifier le statut de visionnage.'))
    } finally {
      setBlockingLoading(false)
    }
  }

  const handleReactivate = async () => {
    if (!auth?.token || !profileId || reactivating) return
    setReactivating(true)
    setError('')
    try {
      await api.users.reactivateProfile(auth.token, profileId)
      setIsViewingBlocked(false)
      setSavedMsg('Profil réactivé et compteur du jour réinitialisé.')
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de réactiver le profil.'))
    } finally {
      setReactivating(false)
    }
  }

  const handleClearHistory = () => {
    if (!profileId || clearingHistory) return
    Alert.alert(
      "Effacer l'historique",
      `Effacer tout l'historique de visionnage de « ${displayName.trim() || 'ce profil'} » ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Effacer',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              if (!auth?.token) return
              setClearingHistory(true)
              try {
                await api.users.clearWatchHistory(auth.token, profileId)
                setHistory([])
                setSavedMsg('Historique effacé.')
              } catch (e) {
                setError(getAuthErrorMessage(e, "Impossible d'effacer l'historique."))
              } finally {
                setClearingHistory(false)
              }
            })()
          },
        },
      ],
    )
  }

  const handleChangePin = async () => {
    if (!auth?.token || !profileId || pinSaving) return
    setPinError('')
    setPinSuccess('')
    if (!PIN_REGEX.test(currentPin)) {
      setPinError('Le PIN actuel doit contenir 4 à 6 chiffres.')
      return
    }
    if (!PIN_REGEX.test(newPin)) {
      setPinError('Le nouveau PIN doit contenir 4 à 6 chiffres.')
      return
    }
    if (newPin !== confirmNewPin) {
      setPinError('Les nouveaux codes PIN ne correspondent pas.')
      return
    }

    setPinSaving(true)
    try {
      await api.users.changePin(auth.token, profileId, { currentPin, newPin })
      setCurrentPin('')
      setNewPin('')
      setConfirmNewPin('')
      setPinSuccess('Code PIN modifié avec succès.')
    } catch (e) {
      setPinError(getAuthErrorMessage(e, 'Impossible de modifier le code PIN.'))
    } finally {
      setPinSaving(false)
    }
  }

  const confirmDelete = () => {
    if (!profileId || deleting) return
    Alert.alert(
      'Supprimer le profil',
      `Voulez-vous vraiment supprimer le profil « ${displayName.trim() || 'enfant'} » ? Cette action est irréversible.`,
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
                await api.users.deleteProfile(auth.token, profileId)
                if (childCtx?.session?.profileId === profileId) {
                  await childCtx.clear()
                }
                navigation.goBack()
              } catch (e) {
                setError(getAuthErrorMessage(e, 'Impossible de supprimer ce profil.'))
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
          {fromPlaylist && !isEditing ? (
            <View style={styles.successBox}>
              <Text style={styles.successText}>
                Créez d’abord un profil : chaque playlist est rattachée à un profil.
              </Text>
            </View>
          ) : null}

          {profileLimitReached ? (
            <View style={styles.errorBox} accessibilityRole="alert">
              <Text style={styles.errorText}>
                Limite atteinte : {limits?.profiles.max} profils maximum avec le forfait gratuit. Passez à Premium.
              </Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {savedMsg ? (
            <View style={styles.successBox}>
              <Text style={styles.successText}>{savedMsg}</Text>
            </View>
          ) : null}

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Informations du profil</Text>

            <Text style={styles.label}>Prénom / Nom affiché</Text>
            <TvTextInput
              style={styles.input}
              value={displayName}
              onChangeText={setDisplayName}
              maxLength={30}
              placeholder="Ex : Lila"
              placeholderTextColor="#9ca3af"
              focusColor={TV_THEME.brandBlue}
            />

            <Text style={styles.label}>Tranche d&apos;âge</Text>
            <View style={styles.ageGrid}>
              {AGE_GROUPS.map(g => {
                const active = ageGroup === g.value
                return (
                  <TvFocusable
                    key={g.value}
                    focusColor={TV_THEME.brandBlue}
                    style={[styles.ageChip, active && styles.ageChipActive]}
                    onPress={() => setAgeGroup(g.value)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.ageChipText, active && styles.ageChipTextActive]}>{g.label}</Text>
                  </TvFocusable>
                )
              })}
            </View>

            {!isEditing && (
              <>
                <View style={styles.rowTwo}>
                  <View style={styles.halfCol}>
                    <Text style={styles.label}>Code PIN</Text>
                    <TvTextInput
                      style={styles.input}
                      value={pin}
                      onChangeText={t => setPin(t.replace(/\D/g, ''))}
                      keyboardType="number-pad"
                      secureTextEntry
                      maxLength={6}
                      placeholder="4–6 chiffres"
                      placeholderTextColor="#9ca3af"
                      focusColor={TV_THEME.brandBlue}
                    />
                  </View>
                  <View style={styles.halfCol}>
                    <Text style={styles.label}>Confirmer PIN</Text>
                    <TvTextInput
                      style={styles.input}
                      value={pinConfirm}
                      onChangeText={t => setPinConfirm(t.replace(/\D/g, ''))}
                      keyboardType="number-pad"
                      secureTextEntry
                      maxLength={6}
                      placeholder="Répéter"
                      placeholderTextColor="#9ca3af"
                      focusColor={TV_THEME.brandBlue}
                    />
                  </View>
                </View>
              </>
            )}

            <View style={styles.switchRow}>
              <View style={styles.switchTextWrap}>
                <Text style={styles.switchTitle}>Limiter le temps d&apos;écran</Text>
                <Text style={styles.switchDesc}>Définir une durée max par jour et par session</Text>
              </View>
              <Switch
                value={timerEnabled}
                onValueChange={setTimerEnabled}
                trackColor={{ false: '#cbd5e1', true: '#7dd3fc' }}
                thumbColor={timerEnabled ? '#1c90d8' : '#f8fafc'}
              />
            </View>

            {timerEnabled && (
              <View style={styles.rowTwo}>
                <View style={styles.halfCol}>
                  <Text style={styles.label}>Max / jour (min)</Text>
                  <TvTextInput
                    style={styles.input}
                    value={dailyLimitMin}
                    onChangeText={t => setDailyLimitMin(t.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    maxLength={3}
                    placeholder="Ex : 60"
                    placeholderTextColor="#9ca3af"
                    focusColor={TV_THEME.brandBlue}
                  />
                </View>
                <View style={styles.halfCol}>
                  <Text style={styles.label}>Max / session (min)</Text>
                  <TvTextInput
                    style={styles.input}
                    value={sessionLimitMin}
                    onChangeText={t => setSessionLimitMin(t.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    maxLength={3}
                    placeholder="Ex : 30"
                    placeholderTextColor="#9ca3af"
                    focusColor={TV_THEME.brandBlue}
                  />
                </View>
              </View>
            )}

            <View style={styles.switchRow}>
              <View style={styles.switchTextWrap}>
                <Text style={styles.switchTitle}>Mode sans recherche</Text>
                <Text style={styles.switchDesc}>Masque la recherche pour limiter aux playlists approuvées</Text>
              </View>
              <Switch
                value={searchDisabled}
                onValueChange={setSearchDisabled}
                trackColor={{ false: '#cbd5e1', true: '#7dd3fc' }}
                thumbColor={searchDisabled ? '#1c90d8' : '#f8fafc'}
              />
            </View>

            <View style={styles.rowTwo}>
              <View style={styles.halfCol}>
                <Text style={styles.label}>Coucher début (HH:MM)</Text>
                <TvTextInput
                  style={styles.input}
                  value={bedtimeStart}
                  onChangeText={setBedtimeStart}
                  maxLength={5}
                  placeholder="20:30"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.brandBlue}
                />
              </View>
              <View style={styles.halfCol}>
                <Text style={styles.label}>Coucher fin (HH:MM)</Text>
                <TvTextInput
                  style={styles.input}
                  value={bedtimeEnd}
                  onChangeText={setBedtimeEnd}
                  maxLength={5}
                  placeholder="07:00"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.brandBlue}
                />
              </View>
            </View>

            <View style={styles.rowTwo}>
              <View style={styles.halfCol}>
                <Text style={styles.label}>Pause toutes les (min)</Text>
                <TvTextInput
                  style={styles.input}
                  value={breakIntervalMin}
                  onChangeText={t => setBreakIntervalMin(t.replace(/\D/g, ''))}
                  keyboardType="number-pad"
                  maxLength={3}
                  placeholder="Ex : 30"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.brandBlue}
                />
              </View>
              <View style={styles.halfCol}>
                <Text style={styles.label}>Durée pause (min)</Text>
                <TvTextInput
                  style={styles.input}
                  value={breakDurationMin}
                  onChangeText={t => setBreakDurationMin(t.replace(/\D/g, ''))}
                  keyboardType="number-pad"
                  maxLength={2}
                  placeholder="Ex : 5"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.brandBlue}
                />
              </View>
            </View>

            <TvFocusable
              style={[styles.primaryBtn, (saving || profileLimitReached) && styles.disabledBtn]}
              focusColor={TV_THEME.gold}
              onPress={handleSave}
              disabled={saving || profileLimitReached}
              activeOpacity={0.85}
            >
              {saving
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.primaryBtnText}>{isEditing ? 'Enregistrer les modifications' : 'Créer le profil'}</Text>}
            </TvFocusable>
          </View>

          {isEditing && (
            <>
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Contrôle immédiat</Text>
                <Text style={styles.sectionHint}>
                  {isViewingBlocked
                    ? 'Le visionnage est actuellement bloqué pour cet enfant.'
                    : 'Le visionnage est autorisé selon les limites configurées.'}
                </Text>
                <TvFocusable
                  style={[
                    styles.blockBtn,
                    isViewingBlocked ? styles.unblockBtn : styles.blockBtnWarn,
                    blockingLoading && styles.disabledBtn,
                  ]}
                  focusColor={TV_THEME.brandBlue}
                  onPress={handleToggleViewingBlock}
                  disabled={blockingLoading}
                  activeOpacity={0.85}
                >
                  {blockingLoading ? (
                    <ActivityIndicator color={isViewingBlocked ? '#0369a1' : '#b45309'} />
                  ) : (
                    <Text style={[styles.blockBtnText, isViewingBlocked ? styles.unblockBtnText : styles.blockBtnWarnText]}>
                      {isViewingBlocked ? '▶ Réactiver le visionnage' : '⏸️ Bloquer le visionnage'}
                    </Text>
                  )}
                </TvFocusable>

                <TvFocusable
                  style={[styles.secondaryBtn, { marginTop: 10 }, reactivating && styles.disabledBtn]}
                  focusColor={TV_THEME.brandBlue}
                  onPress={handleReactivate}
                  disabled={reactivating}
                  activeOpacity={0.85}
                >
                  {reactivating
                    ? <ActivityIndicator color="#0369a1" />
                    : <Text style={styles.secondaryBtnText}>🔄 Réinitialiser le temps du jour</Text>}
                </TvFocusable>

                <TvFocusable
                  style={[styles.secondaryBtn, { marginTop: 10, borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}
                  focusColor={TV_THEME.danger}
                  onPress={() => {
                    if (!auth?.token || !profileId) return
                    void api.users.remoteStopSession(auth.token, profileId)
                      .then(() => {
                        setIsViewingBlocked(true)
                        setSavedMsg('Session arrêtée à distance.')
                      })
                      .catch(e => setError(getAuthErrorMessage(e, 'Impossible d’arrêter la session.')))
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.secondaryBtnText, { color: '#dc2626' }]}>⏹ Arrêt immédiat à distance</Text>
                </TvFocusable>
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Filtres &amp; Listes blanches</Text>
                <View style={styles.ageGrid}>
                  {[
                    { value: 'KEYWORD_BLACKLIST', label: 'Mot-clé bloqué' },
                    { value: 'CHANNEL_WHITELIST', label: 'Chaîne autorisée' },
                    { value: 'CHANNEL_BLACKLIST', label: 'Chaîne bloquée' },
                  ].map(opt => (
                    <TvFocusable
                      key={opt.value}
                      focusColor={TV_THEME.brandBlue}
                      style={[styles.ageChip, newBlockType === opt.value && styles.ageChipActive]}
                      onPress={() => setNewBlockType(opt.value)}
                    >
                      <Text style={[styles.ageChipText, newBlockType === opt.value && styles.ageChipTextActive]}>{opt.label}</Text>
                    </TvFocusable>
                  ))}
                </View>
                <View style={styles.rowTwo}>
                  <TvTextInput
                    style={[styles.input, { flex: 1, marginBottom: 0 }]}
                    value={newBlockValue}
                    onChangeText={setNewBlockValue}
                    placeholder="Mot-clé ou slug (ex: youtube)"
                    placeholderTextColor="#9ca3af"
                    focusColor={TV_THEME.brandBlue}
                  />
                  <TvFocusable
                    style={[styles.primaryBtn, { marginTop: 0, paddingHorizontal: 16 }]}
                    focusColor={TV_THEME.gold}
                    onPress={() => {
                      if (!auth?.token || !profileId || !newBlockValue.trim()) return
                      void api.users.createBlock(auth.token, { profileId, type: newBlockType, value: newBlockValue.trim() })
                        .then(created => {
                          setBlocks(prev => [created, ...prev])
                          setNewBlockValue('')
                        })
                        .catch(e => setError(getAuthErrorMessage(e, 'Impossible d’ajouter ce filtre.')))
                    }}
                  >
                    <Text style={styles.primaryBtnText}>Ajouter</Text>
                  </TvFocusable>
                </View>
                {blocks.map(b => (
                  <View key={b.id} style={styles.activityRow}>
                    <Text style={styles.activityTitle}>{b.type}: {b.value}</Text>
                    <TvFocusable
                      focusColor={TV_THEME.danger}
                      onPress={() => {
                        if (!auth?.token) return
                        void api.users.deleteBlock(auth.token, b.id)
                          .then(() => setBlocks(prev => prev.filter(item => item.id !== b.id)))
                      }}
                    >
                      <Text style={styles.clearLink}>Supprimer</Text>
                    </TvFocusable>
                  </View>
                ))}
              </View>

              <View style={styles.card}>
                <View style={styles.historyHeader}>
                  <Text style={styles.sectionTitle}>Activité &amp; Favoris</Text>
                  {history.length > 0 && (
                    <TvFocusable focusColor={TV_THEME.danger} onPress={handleClearHistory} disabled={clearingHistory}>
                      <Text style={styles.clearLink}>{clearingHistory ? '…' : 'Effacer historique'}</Text>
                    </TvFocusable>
                  )}
                </View>
                <Text style={styles.activityStat}>
                  🎬 {history.length} visionnage{history.length !== 1 ? 's' : ''} récent{history.length !== 1 ? 's' : ''} · ❤️ {favorites.length} favori{favorites.length !== 1 ? 's' : ''}
                </Text>
                {history.slice(0, 5).map(item => (
                  <View key={item.id} style={styles.activityRow}>
                    <Text style={styles.activityTitle} numberOfLines={1}>• {item.video.title}</Text>
                    <Text style={styles.activityMeta}>
                      {Math.max(1, Math.round(item.durationWatchedSec / 60))}m
                    </Text>
                  </View>
                ))}
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Changer le code PIN</Text>

                {pinError ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{pinError}</Text>
                  </View>
                ) : null}

                {pinSuccess ? (
                  <View style={styles.successBox}>
                    <Text style={styles.successText}>{pinSuccess}</Text>
                  </View>
                ) : null}

                <Text style={styles.label}>PIN actuel</Text>
                <TvTextInput
                  style={styles.input}
                  value={currentPin}
                  onChangeText={t => setCurrentPin(t.replace(/\D/g, ''))}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={6}
                  placeholder="••••"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.brandBlue}
                />

                <View style={styles.rowTwo}>
                  <View style={styles.halfCol}>
                    <Text style={styles.label}>Nouveau PIN</Text>
                    <TvTextInput
                      style={styles.input}
                      value={newPin}
                      onChangeText={t => setNewPin(t.replace(/\D/g, ''))}
                      keyboardType="number-pad"
                      secureTextEntry
                      maxLength={6}
                      placeholder="4–6 chiffres"
                      placeholderTextColor="#9ca3af"
                      focusColor={TV_THEME.brandBlue}
                    />
                  </View>
                  <View style={styles.halfCol}>
                    <Text style={styles.label}>Confirmer</Text>
                    <TvTextInput
                      style={styles.input}
                      value={confirmNewPin}
                      onChangeText={t => setConfirmNewPin(t.replace(/\D/g, ''))}
                      keyboardType="number-pad"
                      secureTextEntry
                      maxLength={6}
                      placeholder="Répéter"
                      placeholderTextColor="#9ca3af"
                      focusColor={TV_THEME.brandBlue}
                    />
                  </View>
                </View>

                <TvFocusable
                  style={[styles.secondaryBtn, pinSaving && styles.disabledBtn]}
                  focusColor={TV_THEME.brandBlue}
                  onPress={handleChangePin}
                  disabled={pinSaving}
                  activeOpacity={0.85}
                >
                  {pinSaving
                    ? <ActivityIndicator color="#0369a1" />
                    : <Text style={styles.secondaryBtnText}>Mettre à jour le PIN</Text>}
                </TvFocusable>
              </View>

              <View style={styles.dangerCard}>
                <Text style={styles.dangerTitle}>Zone de suppression</Text>
                <Text style={styles.dangerDesc}>
                  Supprimer ce profil effacera son accès depuis l&apos;espace enfant.
                </Text>
                <TvFocusable
                  style={[styles.deleteBtn, deleting && styles.disabledBtn]}
                  focusColor={TV_THEME.danger}
                  onPress={confirmDelete}
                  disabled={deleting}
                  activeOpacity={0.85}
                >
                  {deleting
                    ? <ActivityIndicator color="#dc2626" />
                    : <Text style={styles.deleteBtnText}>🗑️ Supprimer ce profil</Text>}
                </TvFocusable>
              </View>
            </>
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
    shadowColor: '#0f172a',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 14 },
  sectionHint: { fontSize: 13, color: '#64748b', marginBottom: 12, lineHeight: 18 },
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
  ageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  ageChip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    minHeight: 40,
    justifyContent: 'center',
  },
  ageChipActive: { borderColor: '#1c90d8', backgroundColor: '#e0f2fe' },
  ageChipText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  ageChipTextActive: { color: '#0369a1', fontWeight: '700' },
  rowTwo: { flexDirection: 'row', gap: 10 },
  halfCol: { flex: 1 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    marginBottom: 12,
  },
  switchTextWrap: { flex: 1 },
  switchTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  switchDesc: { fontSize: 12, color: '#64748b', marginTop: 2 },
  primaryBtn: {
    height: 48,
    backgroundColor: '#1c90d8',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  secondaryBtn: {
    height: 46,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: '#0369a1', fontSize: 14, fontWeight: '700' },
  blockBtn: {
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  blockBtnWarn: { backgroundColor: '#fffbeb', borderColor: '#fde68a' },
  unblockBtn: { backgroundColor: '#f0f9ff', borderColor: '#bae6fd' },
  blockBtnText: { fontSize: 14, fontWeight: '700' },
  blockBtnWarnText: { color: '#b45309' },
  unblockBtnText: { color: '#0369a1' },
  dangerCard: {
    backgroundColor: '#fff5f5',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  dangerTitle: { fontSize: 15, fontWeight: '800', color: '#991b1b', marginBottom: 6 },
  dangerDesc: { fontSize: 13, color: '#b91c1c', marginBottom: 14, lineHeight: 18 },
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
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: '#fecaca', marginBottom: 4 },
  errorText: { color: '#b91c1c', fontSize: 13, fontWeight: '600' },
  successBox: { backgroundColor: '#f0fdf4', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: '#bbf7d0', marginBottom: 4 },
  successText: { color: '#15803d', fontSize: 13, fontWeight: '600' },
  historyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  clearLink: { fontSize: 12, fontWeight: '700', color: '#dc2626', marginBottom: 12 },
  activityStat: { fontSize: 13, color: '#475569', fontWeight: '600', marginBottom: 10 },
  activityRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5, gap: 8 },
  activityTitle: { flex: 1, fontSize: 13, color: '#0f172a' },
  activityMeta: { fontSize: 12, color: '#64748b', fontWeight: '600' },
})
