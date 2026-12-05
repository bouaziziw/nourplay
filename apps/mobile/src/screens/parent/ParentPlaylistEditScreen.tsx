import React, { useCallback, useContext, useEffect, useState } from 'react'
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, ScrollView,
  Share, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { api, PlaylistAccess, PlaylistDetail, VideoSearchResult } from '../../api'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { getAuthErrorMessage } from '../../utils/authError'
import {
  AGE_GROUPS,
  formatScheduleInputValue,
  getLanguageBadge,
  isValidExternalPlaylistUrl,
  LANGUAGE_OPTIONS,
  packPlaylistDescription,
  parseScheduleInputToIso,
  PLAYLIST_CATEGORIES,
  unpackPlaylistDescription,
  VISIBILITY_OPTIONS,
} from '../../utils/playlistCategory'

type Props = NativeStackScreenProps<RootStackParamList, 'ParentPlaylistEdit'>

const APP_WEB_URL = process.env.EXPO_PUBLIC_APP_URL ?? 'https://nour-play.app'

function formatDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m}m${s > 0 ? ` ${s}s` : ''}` : `${sec}s`
}

function getNextHourInput(): string {
  return formatScheduleInputValue(new Date(Date.now() + 60 * 60 * 1000).toISOString())
}

function getTomorrowEveningInput(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(18, 0, 0, 0)
  return formatScheduleInputValue(d.toISOString())
}

export default function ParentPlaylistEditScreen({ route, navigation }: Props) {
  const playlistId = route.params?.playlistId
  const importResult = route.params?.importResult
  const isEditing = Boolean(playlistId)
  const auth = useContext(AuthContext)

  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null)
  const [loading, setLoading] = useState(isEditing)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  // Core metadata (identical between Web and Mobile)
  const [name, setName] = useState(route.params?.playlistName ?? '')
  const [category, setCategory] = useState('stories')
  const [language, setLanguage] = useState('fr')
  const [description, setDescription] = useState('')
  const [targetAgeGroup, setTargetAgeGroup] = useState<string[]>([])
  const [visibility, setVisibility] = useState<'PRIVATE' | 'SHARED_USERS' | 'SHARED_LINK'>('PRIVATE')
  const [showLanguageModal, setShowLanguageModal] = useState(false)
  const [showCategoryModal, setShowCategoryModal] = useState(false)

  // External playlist/channel/video import (Create mode, matching Web)
  const [externalPlaylistUrl, setExternalPlaylistUrl] = useState('')
  const [importExternalPlaylist, setImportExternalPlaylist] = useState(false)

  // Schedule (Edit mode)
  const [scheduleValue, setScheduleValue] = useState('')
  const [scheduling, setScheduling] = useState(false)
  const [scheduleResult, setScheduleResult] = useState<string | null | undefined>(undefined)
  const [scheduleError, setScheduleError] = useState('')

  // Sharing (Edit mode)
  const [shareEmail, setShareEmail] = useState('')
  const [shareRole, setShareRole] = useState<'VIEWER' | 'EDITOR'>('VIEWER')
  const [sharing, setSharing] = useState(false)
  const [shareResult, setShareResult] = useState<PlaylistAccess | null>(null)
  const [shareError, setShareError] = useState('')
  const [shareLink, setShareLink] = useState('')
  const [generatingLink, setGeneratingLink] = useState(false)

  // Video search & management (Edit mode)
  const [searchQ, setSearchQ] = useState('')
  const [searchLang, setSearchLang] = useState('')
  const [searchResults, setSearchResults] = useState<VideoSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [addingVideoId, setAddingVideoId] = useState<string | null>(null)
  const [removingVideoId, setRemovingVideoId] = useState<string | null>(null)
  const [approvingVideoId, setApprovingVideoId] = useState<string | null>(null)
  const [approvingPlaylist, setApprovingPlaylist] = useState(false)
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null)
  const [editedVideoTitle, setEditedVideoTitle] = useState('')

  const loadPlaylist = useCallback(async () => {
    if (!auth?.token || !playlistId) return
    setLoading(true)
    setError('')
    try {
      const pl = await api.playlists.getById(auth.token, playlistId)
      setPlaylist(pl)
      const unpacked = unpackPlaylistDescription(pl.description, pl.name)
      setName(pl.name)
      setDescription(unpacked.cleanDescription)
      setCategory(unpacked.category)
      if (pl.visibility === 'SHARED_USERS' || pl.visibility === 'SHARED_LINK' || pl.visibility === 'PRIVATE') {
        setVisibility(pl.visibility)
      }
      setTargetAgeGroup(pl.targetAgeGroup ?? [])
      setLanguage(pl.languages?.[0] ?? 'fr')
      if (pl.scheduledPublishAt) {
        setScheduleValue(formatScheduleInputValue(pl.scheduledPublishAt))
      }
      if (pl.shareToken) {
        setShareLink(`${APP_WEB_URL}/fr/shared/${pl.shareToken}`)
      }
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

  const toggleAge = (value: string) => {
    setTargetAgeGroup(prev => (prev.includes(value) ? prev.filter(v => v !== value) : [...prev, value]))
  }

  const handleCreate = async () => {
    if (!auth?.token || saving) return
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Le nom de la playlist est obligatoire.')
      return
    }
    const trimmedUrl = externalPlaylistUrl.trim()
    if (importExternalPlaylist && !isValidExternalPlaylistUrl(trimmedUrl)) {
      setError('Entrez une URL valide commençant par http:// ou https:// (YouTube, Vimeo, Dailymotion).')
      return
    }

    setError('')
    setSaving(true)
    try {
      const packedDesc = packPlaylistDescription(category, description)
      const pl = await api.playlists.create(auth.token, {
        name: trimmedName,
        description: packedDesc || undefined,
        visibility,
        targetAgeGroup,
        languages: language ? [language] : ['fr'],
        ...(importExternalPlaylist && trimmedUrl
          ? {
              importExternalPlaylist: true,
              externalPlaylistUrl: trimmedUrl,
            }
          : {}),
      })
      const nextImportResult = pl.importedVideoCount === undefined
        ? undefined
        : {
            imported: pl.importedVideoCount,
            pending: pl.pendingValidationCount ?? 0,
            skipped: pl.skippedVideoCount ?? 0,
            queueFailed: pl.validationQueueFailedCount ?? 0,
          }
      navigation.replace('ParentPlaylistEdit', {
        playlistId: pl.id,
        playlistName: pl.name,
        importResult: nextImportResult,
      })
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Une erreur est survenue.'))
      setSaving(false)
    }
  }

  const handleSaveMeta = async () => {
    if (!auth?.token || !playlistId || saving) return
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Le nom de la playlist est obligatoire.')
      return
    }
    setError('')
    setSaving(true)
    try {
      const packedDesc = packPlaylistDescription(category, description)
      await api.playlists.update(auth.token, playlistId, {
        name: trimmedName,
        description: packedDesc || undefined,
        visibility,
        targetAgeGroup,
        languages: language ? [language] : ['fr'],
      })
      setPlaylist(prev => (prev ? { ...prev, name: trimmedName, description: packedDesc, visibility, targetAgeGroup, languages: [language] } : prev))
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Erreur lors de la sauvegarde.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDuplicate = async () => {
    if (!auth?.token || !playlistId || duplicating) return
    setDuplicating(true)
    setError('')
    try {
      const copy = await api.playlists.duplicate(auth.token, playlistId)
      navigation.replace('ParentPlaylistEdit', { playlistId: copy.id, playlistName: copy.name })
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Erreur lors de la duplication.'))
    } finally {
      setDuplicating(false)
    }
  }

  const confirmDelete = () => {
    if (!playlistId || deleting) return
    Alert.alert(
      'Supprimer la playlist',
      `Supprimer définitivement la playlist « ${name.trim() || 'cette playlist'} » ? Cette action est irréversible.`,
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
                setError(getAuthErrorMessage(e, 'Erreur lors de la suppression de la playlist.'))
                setDeleting(false)
              }
            })()
          },
        },
      ],
    )
  }

  const handleSchedule = async () => {
    if (!auth?.token || !playlistId || scheduling) return
    const iso = parseScheduleInputToIso(scheduleValue)
    if (!iso) {
      setScheduleError('Format invalide. Utilisez AAAA-MM-JJ HH:MM (ex : 2026-12-31 18:00).')
      return
    }
    setScheduling(true)
    setScheduleError('')
    try {
      const result = await api.playlists.schedule(auth.token, playlistId, iso)
      setScheduleResult(result.scheduledPublishAt)
    } catch (e) {
      setScheduleError(getAuthErrorMessage(e, 'Erreur lors de la planification.'))
    } finally {
      setScheduling(false)
    }
  }

  const handleClearSchedule = async () => {
    if (!auth?.token || !playlistId || scheduling) return
    setScheduling(true)
    setScheduleError('')
    try {
      await api.playlists.schedule(auth.token, playlistId, null)
      setScheduleValue('')
      setScheduleResult(null)
    } catch (e) {
      setScheduleError(getAuthErrorMessage(e, 'Erreur lors de l’annulation.'))
    } finally {
      setScheduling(false)
    }
  }

  const handleShareUser = async () => {
    if (!auth?.token || !playlistId || !shareEmail.trim() || sharing) return
    setSharing(true)
    setShareError('')
    setShareResult(null)
    try {
      const result = await api.playlists.share(auth.token, playlistId, {
        email: shareEmail.trim(),
        role: shareRole,
      })
      setShareResult(result)
      setShareEmail('')
    } catch (e) {
      setShareError(getAuthErrorMessage(e, 'Erreur lors du partage.'))
    } finally {
      setSharing(false)
    }
  }

  const handleGenerateLink = async () => {
    if (!auth?.token || !playlistId || generatingLink) return
    setGeneratingLink(true)
    setShareError('')
    try {
      const { shareToken } = await api.playlists.generateShareLink(auth.token, playlistId)
      const link = `${APP_WEB_URL}/fr/shared/${shareToken}`
      setShareLink(link)
      void loadPlaylist()
    } catch (e) {
      setShareError(getAuthErrorMessage(e, 'Impossible de générer le lien de partage.'))
    } finally {
      setGeneratingLink(false)
    }
  }

  const handleShareNativeLink = async () => {
    if (!shareLink) return
    try {
      await Share.share({ message: shareLink, url: shareLink })
    } catch {
      // User dismissed share sheet
    }
  }

  const handleSearchVideos = async () => {
    if (!auth?.token || searching) return
    setSearching(true)
    try {
      const res = await api.videos.search(auth.token, {
        q: searchQ.trim() || undefined,
        language: searchLang.trim() || undefined,
        limit: 20,
      })
      setSearchResults(res.items)
    } catch {
      setSearchResults([])
    } finally {
      setSearching(false)
    }
  }

  const handleAddVideo = async (videoId: string) => {
    if (!auth?.token || !playlistId) return
    setAddingVideoId(videoId)
    setError('')
    try {
      await api.playlists.addVideo(auth.token, playlistId, videoId)
      await loadPlaylist()
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible d’ajouter la vidéo.'))
    } finally {
      setAddingVideoId(null)
    }
  }

  const handleRemoveVideo = async (videoId: string) => {
    if (!auth?.token || !playlistId) return
    setRemovingVideoId(videoId)
    setError('')
    try {
      await api.playlists.removeVideo(auth.token, playlistId, videoId)
      setPlaylist(pl => (pl
        ? { ...pl, playlistVideos: pl.playlistVideos.filter(pv => pv.video.id !== videoId) }
        : null))
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de retirer la vidéo.'))
    } finally {
      setRemovingVideoId(null)
    }
  }

  const handleApproveVideo = async (videoId: string) => {
    if (!auth?.token) return
    setApprovingVideoId(videoId)
    setError('')
    try {
      await api.videos.approveSubmission(auth.token, videoId)
      await loadPlaylist()
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de lancer la validation de cette vidéo.'))
    } finally {
      setApprovingVideoId(null)
    }
  }

  const handleApprovePlaylist = async () => {
    if (!auth?.token || !playlistId) return
    setApprovingPlaylist(true)
    setError('')
    try {
      const { queued } = await api.videos.approvePlaylistSubmissions(auth.token, playlistId)
      await loadPlaylist()
      if (queued <= 0) {
        setError('Aucune vidéo en attente à envoyer en validation.')
      }
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de lancer la validation des vidéos.'))
    } finally {
      setApprovingPlaylist(false)
    }
  }

  const handleSaveVideoTitle = async (videoId: string) => {
    if (!auth?.token || !editedVideoTitle.trim()) return
    setError('')
    try {
      const updated = await api.videos.updateSubmission(auth.token, videoId, { title: editedVideoTitle.trim() })
      setPlaylist(current => (current
        ? {
            ...current,
            playlistVideos: current.playlistVideos.map(item => (item.video.id === videoId
              ? { ...item, video: { ...item.video, title: updated.title } }
              : item)),
          }
        : null))
      setEditingVideoId(null)
      setEditedVideoTitle('')
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de modifier cette vidéo.'))
    }
  }

  const moveVideo = async (videoId: string, direction: -1 | 1) => {
    if (!playlist || !auth?.token || !playlistId) return
    const sorted = [...playlist.playlistVideos].sort((a, b) => a.position - b.position)
    const idx = sorted.findIndex(pv => pv.video.id === videoId)
    const newIdx = idx + direction
    if (newIdx < 0 || newIdx >= sorted.length) return

    const newOrder = [...sorted]
    ;[newOrder[idx], newOrder[newIdx]] = [newOrder[newIdx], newOrder[idx]]
    const videoIds = newOrder.map(pv => pv.video.id)

    setPlaylist(pl => (pl ? { ...pl, playlistVideos: newOrder.map((pv, i) => ({ ...pv, position: i + 1 })) } : null))
    try {
      await api.playlists.reorderVideos(auth.token, playlistId, videoIds)
    } catch {
      void loadPlaylist()
    }
  }

  const selectedLangBadge = getLanguageBadge(language)
  const selectedCatObj = PLAYLIST_CATEGORIES.find(c => c.id === category) ?? PLAYLIST_CATEGORIES[PLAYLIST_CATEGORIES.length - 1]

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1c90d8" />
      </View>
    )
  }

  const sortedVideos = playlist ? [...playlist.playlistVideos].sort((a, b) => a.position - b.position) : []
  const playlistVideoIds = new Set(sortedVideos.map(pv => pv.video.id))
  const pendingValidationVideos = sortedVideos.filter(pv => pv.video.validationStatus === 'PENDING')

  // ── CREATE MODE (100% matching Web new/page.tsx) ──────────────────────────
  if (!isEditing) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kav}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <View style={styles.pageHeader}>
              <Text style={styles.pageTitle}>Nouvelle playlist</Text>
              <Text style={styles.pageSubtitle}>
                Organisez vos vidéos familiales par univers thématique et tranche d&apos;âge.
              </Text>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.card}>
              {/* 1. Nom */}
              <Text style={styles.label}>Nom de la playlist *</Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                maxLength={100}
                placeholder="Ex : Histoires du soir & Prophètes, Safari des animaux..."
                placeholderTextColor="#9ca3af"
              />

              {/* 2. Catégorie thématique */}
              <View style={styles.labelRow}>
                <Text style={styles.labelNoMargin}>Catégorie thématique *</Text>
                <Text style={styles.labelHintRight}>Définit le style et le classement</Text>
              </View>
              <View style={styles.categoryList}>
                {PLAYLIST_CATEGORIES.map(cat => {
                  const selected = category === cat.id
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[styles.categoryCard, selected && styles.categoryCardActive]}
                      onPress={() => setCategory(cat.id)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.categoryEmoji}>{cat.emoji}</Text>
                      <View style={styles.categoryInfo}>
                        <Text style={[styles.categoryLabel, selected && styles.categoryLabelActive]}>
                          {cat.label}
                        </Text>
                        <Text style={styles.categoryDesc} numberOfLines={2}>
                          {cat.desc}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {/* 3. Langue principale */}
              <Text style={styles.label}>Langue de la playlist *</Text>
              <TouchableOpacity
                style={styles.selectBtn}
                onPress={() => setShowLanguageModal(true)}
                activeOpacity={0.8}
              >
                <Text style={styles.selectBtnText}>
                  {selectedLangBadge.flag} {selectedLangBadge.label}
                </Text>
                <Text style={styles.selectChevron}>▾</Text>
              </TouchableOpacity>
              <Text style={styles.helperText}>
                Sélectionnez la langue principale pour filtrer et recommander les contenus adaptés.
              </Text>

              {/* 4. Description */}
              <Text style={styles.label}>
                Description <Text style={styles.optionalTag}>(optionnel)</Text>
              </Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                maxLength={500}
                multiline
                numberOfLines={3}
                placeholder="Présentez le contenu et les thèmes abordés dans cette playlist…"
                placeholderTextColor="#9ca3af"
              />

              {/* 5. Tranches d'âge cibles */}
              <Text style={styles.label}>Tranches d&apos;âge cibles</Text>
              <View style={styles.chipRow}>
                {AGE_GROUPS.map(g => {
                  const active = targetAgeGroup.includes(g.value)
                  return (
                    <TouchableOpacity
                      key={g.value}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => toggleAge(g.value)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{g.label} ans</Text>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {/* 6. Visibilité */}
              <Text style={styles.label}>Visibilité</Text>
              <View style={styles.visibilityList}>
                {VISIBILITY_OPTIONS.map(v => {
                  const active = visibility === v.value
                  return (
                    <TouchableOpacity
                      key={v.value}
                      style={[styles.visibilityCard, active && styles.visibilityCardActive]}
                      onPress={() => setVisibility(v.value)}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                        {active ? <View style={styles.radioInner} /> : null}
                      </View>
                      <View style={styles.visibilityInfo}>
                        <Text style={styles.visibilityLabel}>{v.label}</Text>
                        <Text style={styles.visibilityDesc}>{v.desc}</Text>
                      </View>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {/* 7. Import optionnel depuis URL externe */}
              <View style={styles.importDivider}>
                <Text style={styles.label}>
                  URL d’une playlist, chaîne ou vidéo (YouTube, Vimeo, Dailymotion...){' '}
                  <Text style={styles.optionalTag}>(optionnel)</Text>
                </Text>
                <TextInput
                  style={styles.input}
                  value={externalPlaylistUrl}
                  onChangeText={val => {
                    setExternalPlaylistUrl(val)
                    if (!val.trim()) setImportExternalPlaylist(false)
                  }}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="https://www.youtube.com/@chaine ou lien de playlist/vidéo"
                  placeholderTextColor="#9ca3af"
                />

                {externalPlaylistUrl.trim() ? (
                  <TouchableOpacity
                    style={[styles.importCheckBoxCard, importExternalPlaylist && styles.importCheckBoxCardActive]}
                    onPress={() => setImportExternalPlaylist(prev => !prev)}
                    activeOpacity={0.85}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: importExternalPlaylist }}
                  >
                    <View style={[styles.checkboxBox, importExternalPlaylist && styles.checkboxBoxActive]}>
                      {importExternalPlaylist ? <Text style={styles.checkboxTick}>✓</Text> : null}
                    </View>
                    <View style={styles.importCheckTextWrap}>
                      <Text style={styles.importCheckTitle}>
                        Importer les vidéos de cette playlist, chaîne ou vidéo
                      </Text>
                      <Text style={styles.importCheckDesc}>
                        Chaque vidéo importée sera analysée et envoyée automatiquement en validation prioritaire.
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : null}
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, saving && styles.disabledBtn]}
                onPress={() => { void handleCreate() }}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <View style={styles.savingRow}>
                    <ActivityIndicator color="#fff" size="small" />
                    <Text style={styles.primaryBtnText}>
                      {importExternalPlaylist ? 'Importation des vidéos...' : 'Création en cours...'}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.primaryBtnText}>Créer et organiser les vidéos →</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>

        {/* Language selector modal */}
        <Modal visible={showLanguageModal} transparent animationType="slide" onRequestClose={() => setShowLanguageModal(false)}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowLanguageModal(false)} />
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Langue de la playlist</Text>
            <ScrollView style={styles.modalList}>
              {LANGUAGE_OPTIONS.map(opt => {
                const active = language === opt.value
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.modalOption, active && styles.modalOptionActive]}
                    onPress={() => {
                      setLanguage(opt.value)
                      setShowLanguageModal(false)
                    }}
                  >
                    <Text style={[styles.modalOptionText, active && styles.modalOptionTextActive]}>
                      {opt.flag} {opt.label}
                    </Text>
                    {active ? <Text style={styles.modalCheck}>✓</Text> : null}
                  </TouchableOpacity>
                )
              })}
            </ScrollView>
          </View>
        </Modal>
      </SafeAreaView>
    )
  }

  // ── EDIT MODE (matching Web edit/page.tsx) ────────────────────────────────
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kav}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* Header with Duplicate, Preview, Delete */}
          <View style={styles.editHeaderCard}>
            <View style={styles.editHeaderTop}>
              <View style={styles.editHeaderTitleWrap}>
                <Text style={styles.pageTitle} numberOfLines={1}>{playlist?.name ?? name}</Text>
                <Text style={styles.videoCountText}>
                  {sortedVideos.length} vidéo{sortedVideos.length !== 1 ? 's' : ''}
                </Text>
              </View>
            </View>
            <View style={styles.headerActionsRow}>
              <TouchableOpacity
                style={[styles.headerActionBtn, duplicating && styles.disabledBtn]}
                onPress={() => { void handleDuplicate() }}
                disabled={duplicating}
                activeOpacity={0.8}
              >
                <Text style={styles.headerActionText}>{duplicating ? '…' : 'Dupliquer'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.headerActionBtnIndigo}
                onPress={() => navigation.navigate('ParentPlaylistDetail', {
                  playlistId: playlistId!,
                  playlistName: name.trim() || playlist?.name || '',
                })}
                activeOpacity={0.8}
              >
                <Text style={styles.headerActionTextIndigo}>Aperçu</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.headerActionBtnDanger, deleting && styles.disabledBtn]}
                onPress={confirmDelete}
                disabled={deleting}
                activeOpacity={0.8}
              >
                <Text style={styles.headerActionTextDanger}>{deleting ? '…' : 'Supprimer'}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {importResult ? (
            <View style={styles.importBanner}>
              <Text style={styles.importBannerText}>
                {importResult.imported} vidéo{importResult.imported !== 1 ? 's' : ''} importée{importResult.imported !== 1 ? 's' : ''} dans cette playlist.
              </Text>
              {importResult.pending > 0 ? (
                <Text style={styles.importBannerSub}>
                  {importResult.pending} vidéo{importResult.pending !== 1 ? 's sont' : ' est'} en cours de validation automatique prioritaire.
                </Text>
              ) : null}
              {importResult.skipped > 0 ? (
                <Text style={styles.importBannerSub}>
                  {importResult.skipped} vidéo{importResult.skipped !== 1 ? 's n’ont pas pu être ajoutées' : ' n’a pas pu être ajoutée'} car {importResult.skipped !== 1 ? 'elles sont' : 'elle est'} indisponible ou en cours de validation.
                </Text>
              ) : null}
              {importResult.queueFailed > 0 ? (
                <Text style={styles.importBannerErr}>
                  {importResult.queueFailed} vidéo{importResult.queueFailed === 1 ? ' n’a pas pu être envoyée' : 's n’ont pas pu être envoyées'} en validation automatique. Contactez un administrateur pour relancer la file.
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* 1. Informations */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Informations</Text>

            <Text style={styles.label}>Nom</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              maxLength={100}
              placeholder="Nom de la playlist"
              placeholderTextColor="#9ca3af"
            />

            <Text style={styles.label}>Description</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={description}
              onChangeText={setDescription}
              maxLength={500}
              multiline
              numberOfLines={2}
              placeholder="Courte description..."
              placeholderTextColor="#9ca3af"
            />

            <Text style={styles.label}>Catégorie thématique</Text>
            <TouchableOpacity
              style={styles.selectBtn}
              onPress={() => setShowCategoryModal(true)}
              activeOpacity={0.8}
            >
              <Text style={styles.selectBtnText}>
                {selectedCatObj.emoji} {selectedCatObj.label}
              </Text>
              <Text style={styles.selectChevron}>▾</Text>
            </TouchableOpacity>
            <View style={{ height: 12 }} />

            <Text style={styles.label}>Langue principale</Text>
            <TouchableOpacity
              style={styles.selectBtn}
              onPress={() => setShowLanguageModal(true)}
              activeOpacity={0.8}
            >
              <Text style={styles.selectBtnText}>
                {selectedLangBadge.flag} {selectedLangBadge.label}
              </Text>
              <Text style={styles.selectChevron}>▾</Text>
            </TouchableOpacity>
            <View style={{ height: 12 }} />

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

            <Text style={styles.label}>Âges cibles</Text>
            <View style={styles.chipRow}>
              {AGE_GROUPS.map(g => {
                const active = targetAgeGroup.includes(g.value)
                return (
                  <TouchableOpacity
                    key={g.value}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => toggleAge(g.value)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{g.label}</Text>
                  </TouchableOpacity>
                )
              })}
            </View>

            <TouchableOpacity
              style={[styles.primaryBtn, saving && styles.disabledBtn]}
              onPress={() => { void handleSaveMeta() }}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.primaryBtnText}>{saved ? '✓ Sauvegardé' : 'Sauvegarder'}</Text>}
            </TouchableOpacity>
          </View>

          {/* 2. Vidéos de la playlist */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitleNoMargin}>Vidéos ({sortedVideos.length})</Text>
              {pendingValidationVideos.length > 0 ? (
                <TouchableOpacity
                  style={[styles.requeueAllBtn, (approvingPlaylist || Boolean(approvingVideoId)) && styles.disabledBtn]}
                  onPress={() => { void handleApprovePlaylist() }}
                  disabled={approvingPlaylist || Boolean(approvingVideoId)}
                >
                  <Text style={styles.requeueAllBtnText}>
                    {approvingPlaylist ? 'Envoi…' : `Relancer (${pendingValidationVideos.length})`}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {sortedVideos.length === 0 ? (
              <Text style={styles.emptySectionText}>
                Aucune vidéo — recherchez ci-dessous pour en ajouter.
              </Text>
            ) : (
              <View style={styles.videoList}>
                {sortedVideos.map((pv, idx) => (
                  <View key={pv.video.id} style={styles.videoRow}>
                    <Text style={styles.videoPos}>{pv.position}</Text>
                    <View style={styles.videoInfo}>
                      {editingVideoId === pv.video.id ? (
                        <View style={styles.inlineEditRow}>
                          <TextInput
                            style={styles.inlineEditInput}
                            value={editedVideoTitle}
                            onChangeText={setEditedVideoTitle}
                            maxLength={200}
                            autoFocus
                          />
                          <TouchableOpacity onPress={() => { void handleSaveVideoTitle(pv.video.id) }}>
                            <Text style={styles.inlineOk}>OK</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => setEditingVideoId(null)}>
                            <Text style={styles.inlineCancel}>Annuler</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <Text style={styles.videoTitle} numberOfLines={2}>{pv.video.title}</Text>
                      )}
                      {pv.video.durationSec ? (
                        <Text style={styles.videoMeta}>{formatDuration(pv.video.durationSec)}</Text>
                      ) : null}
                      {pv.video.validationStatus && pv.video.validationStatus !== 'APPROVED' ? (
                        <Text style={styles.videoStatusPending}>
                          {pv.video.validationStatus === 'PENDING'
                            ? 'Validation automatique en cours'
                            : pv.video.validationStatus === 'NEEDS_REVIEW'
                              ? 'En attente de modération'
                              : 'Vidéo refusée'}
                        </Text>
                      ) : null}
                      {pv.video.validationStatus === 'PENDING' ? (
                        <View style={styles.pendingActionsRow}>
                          <TouchableOpacity
                            onPress={() => {
                              setEditingVideoId(pv.video.id)
                              setEditedVideoTitle(pv.video.title)
                            }}
                          >
                            <Text style={styles.pendingEditText}>Modifier</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            disabled={Boolean(approvingVideoId) || approvingPlaylist}
                            onPress={() => { void handleApproveVideo(pv.video.id) }}
                          >
                            <Text style={styles.pendingRetryText}>
                              {approvingVideoId === pv.video.id ? 'Relance…' : 'Relancer'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.videoControls}>
                      <TouchableOpacity
                        style={[styles.iconCtrlBtn, idx === 0 && styles.ctrlDisabled]}
                        onPress={() => { void moveVideo(pv.video.id, -1) }}
                        disabled={idx === 0}
                      >
                        <Text style={styles.iconCtrlText}>▲</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.iconCtrlBtn, idx === sortedVideos.length - 1 && styles.ctrlDisabled]}
                        onPress={() => { void moveVideo(pv.video.id, 1) }}
                        disabled={idx === sortedVideos.length - 1}
                      >
                        <Text style={styles.iconCtrlText}>▼</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.iconCtrlBtnDanger, removingVideoId === pv.video.id && styles.ctrlDisabled]}
                        onPress={() => { void handleRemoveVideo(pv.video.id) }}
                        disabled={removingVideoId === pv.video.id}
                      >
                        <Text style={styles.iconCtrlDangerText}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* 3. Ajouter des vidéos */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Ajouter des vidéos</Text>
            <View style={styles.searchRow}>
              <TextInput
                style={styles.searchInput}
                value={searchQ}
                onChangeText={setSearchQ}
                placeholder="Rechercher une vidéo..."
                placeholderTextColor="#9ca3af"
                returnKeyType="search"
                onSubmitEditing={() => { void handleSearchVideos() }}
              />
              <TextInput
                style={styles.searchLangInput}
                value={searchLang}
                onChangeText={setSearchLang}
                placeholder="Langue"
                placeholderTextColor="#9ca3af"
                autoCapitalize="none"
              />
              <TouchableOpacity
                style={[styles.searchOkBtn, searching && styles.disabledBtn]}
                onPress={() => { void handleSearchVideos() }}
                disabled={searching}
              >
                <Text style={styles.searchOkText}>{searching ? '…' : 'OK'}</Text>
              </TouchableOpacity>
            </View>

            {searchResults.length === 0 && !searching ? (
              <Text style={styles.emptySectionText}>
                {searchQ ? 'Aucun résultat.' : 'Lancez une recherche pour trouver des vidéos approuvées.'}
              </Text>
            ) : (
              <View style={styles.videoList}>
                {searchResults.map(v => {
                  const alreadyAdded = playlistVideoIds.has(v.id)
                  return (
                    <View key={v.id} style={styles.videoRow}>
                      <View style={styles.videoInfo}>
                        <Text style={styles.videoTitle} numberOfLines={2}>{v.title}</Text>
                        <Text style={styles.videoMeta}>
                          {v.language?.toUpperCase()}
                          {v.durationSec ? ` · ${formatDuration(v.durationSec)}` : ''}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[
                          styles.addSearchBtn,
                          alreadyAdded && styles.addSearchBtnAdded,
                          addingVideoId === v.id && styles.disabledBtn,
                        ]}
                        onPress={() => { if (!alreadyAdded) void handleAddVideo(v.id) }}
                        disabled={alreadyAdded || addingVideoId === v.id}
                      >
                        <Text style={[styles.addSearchBtnText, alreadyAdded && styles.addSearchBtnTextAdded]}>
                          {alreadyAdded ? '✓ Ajoutée' : addingVideoId === v.id ? '…' : '+ Ajouter'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )
                })}
              </View>
            )}
          </View>

          {/* 4. Publication programmée */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Publication programmée</Text>
            <Text style={styles.helperTextTop}>
              La playlist passera automatiquement en lien public à la date choisie.
            </Text>

            {playlist?.scheduledPublishAt && scheduleResult === undefined ? (
              <View style={styles.scheduleStatusRow}>
                <Text style={styles.scheduleStatusText}>
                  Programmée pour le {formatScheduleInputValue(playlist.scheduledPublishAt)}
                </Text>
                <TouchableOpacity onPress={() => { void handleClearSchedule() }} disabled={scheduling}>
                  <Text style={styles.clearScheduleText}>Annuler</Text>
                </TouchableOpacity>
              </View>
            ) : scheduleResult !== undefined && scheduleResult !== null ? (
              <View style={styles.scheduleStatusRow}>
                <Text style={styles.scheduleStatusSuccess}>
                  ✓ Programmée pour le {formatScheduleInputValue(scheduleResult)}
                </Text>
                <TouchableOpacity onPress={() => { void handleClearSchedule() }} disabled={scheduling}>
                  <Text style={styles.clearScheduleText}>Annuler</Text>
                </TouchableOpacity>
              </View>
            ) : scheduleResult === null ? (
              <Text style={styles.helperTextTop}>Aucune publication programmée.</Text>
            ) : null}

            <Text style={styles.label}>Date et heure (AAAA-MM-JJ HH:MM)</Text>
            <TextInput
              style={styles.input}
              value={scheduleValue}
              onChangeText={setScheduleValue}
              placeholder="2026-12-31 18:00"
              placeholderTextColor="#9ca3af"
              autoCapitalize="none"
            />
            <View style={styles.presetRow}>
              <TouchableOpacity style={styles.presetChip} onPress={() => setScheduleValue(getNextHourInput())}>
                <Text style={styles.presetChipText}>Dans 1h</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.presetChip} onPress={() => setScheduleValue(getTomorrowEveningInput())}>
                <Text style={styles.presetChipText}>Demain 18h</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={[styles.secondaryBtn, (scheduling || !scheduleValue.trim()) && styles.disabledBtn]}
              onPress={() => { void handleSchedule() }}
              disabled={scheduling || !scheduleValue.trim()}
            >
              <Text style={styles.secondaryBtnText}>{scheduling ? '…' : 'Programmer'}</Text>
            </TouchableOpacity>
            {scheduleError ? <Text style={styles.inlineErrText}>{scheduleError}</Text> : null}
          </View>

          {/* 5. Partage (quand non privé) */}
          {visibility !== 'PRIVATE' ? (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Partage</Text>

              {visibility === 'SHARED_USERS' ? (
                <View>
                  <Text style={styles.helperTextTop}>Inviter un utilisateur par email</Text>
                  <TextInput
                    style={styles.input}
                    value={shareEmail}
                    onChangeText={setShareEmail}
                    placeholder="email@exemple.com"
                    placeholderTextColor="#9ca3af"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <View style={styles.chipRow}>
                    <TouchableOpacity
                      style={[styles.chip, shareRole === 'VIEWER' && styles.chipActive]}
                      onPress={() => setShareRole('VIEWER')}
                    >
                      <Text style={[styles.chipText, shareRole === 'VIEWER' && styles.chipTextActive]}>Lecteur</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.chip, shareRole === 'EDITOR' && styles.chipActive]}
                      onPress={() => setShareRole('EDITOR')}
                    >
                      <Text style={[styles.chipText, shareRole === 'EDITOR' && styles.chipTextActive]}>Éditeur</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, (sharing || !shareEmail.trim()) && styles.disabledBtn]}
                    onPress={() => { void handleShareUser() }}
                    disabled={sharing || !shareEmail.trim()}
                  >
                    <Text style={styles.secondaryBtnText}>{sharing ? '…' : 'Inviter'}</Text>
                  </TouchableOpacity>
                  {shareError ? <Text style={styles.inlineErrText}>{shareError}</Text> : null}
                  {shareResult ? (
                    <Text style={styles.inlineOkText}>
                      Accès accordé ({shareResult.role === 'EDITOR' ? 'éditeur' : 'lecteur'}).
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {visibility === 'SHARED_LINK' ? (
                <View>
                  <Text style={styles.helperTextTop}>Lien de partage public</Text>
                  {shareLink ? (
                    <View style={styles.shareLinkWrap}>
                      <TextInput
                        style={[styles.input, styles.monoInput]}
                        value={shareLink}
                        editable={false}
                        selectTextOnFocus
                      />
                      <TouchableOpacity style={styles.secondaryBtn} onPress={() => { void handleShareNativeLink() }}>
                        <Text style={styles.secondaryBtnText}>Partager le lien</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[styles.secondaryBtn, generatingLink && styles.disabledBtn]}
                      onPress={() => { void handleGenerateLink() }}
                      disabled={generatingLink}
                    >
                      <Text style={styles.secondaryBtnText}>{generatingLink ? '…' : 'Générer un lien'}</Text>
                    </TouchableOpacity>
                  )}
                  {shareError ? <Text style={styles.inlineErrText}>{shareError}</Text> : null}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* 6. Zone de danger */}
          <View style={styles.dangerCard}>
            <Text style={styles.dangerTitle}>⚠️ Zone de danger</Text>
            <Text style={styles.dangerDesc}>
              Supprimer cette playlist la retirera définitivement de votre compte et du mode enfant.
            </Text>
            <TouchableOpacity
              style={[styles.deleteBtn, deleting && styles.disabledBtn]}
              onPress={confirmDelete}
              disabled={deleting}
              activeOpacity={0.85}
            >
              {deleting
                ? <ActivityIndicator color="#ffffff" />
                : <Text style={styles.deleteBtnText}>🗑️ Supprimer définitivement cette playlist</Text>}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Category selector modal (Edit mode) */}
      <Modal visible={showCategoryModal} transparent animationType="slide" onRequestClose={() => setShowCategoryModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowCategoryModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>Catégorie thématique</Text>
          <ScrollView style={styles.modalList}>
            {PLAYLIST_CATEGORIES.map(cat => {
              const active = category === cat.id
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[styles.modalOption, active && styles.modalOptionActive]}
                  onPress={() => {
                    setCategory(cat.id)
                    setShowCategoryModal(false)
                  }}
                >
                  <Text style={[styles.modalOptionText, active && styles.modalOptionTextActive]}>
                    {cat.emoji} {cat.label}
                  </Text>
                  {active ? <Text style={styles.modalCheck}>✓</Text> : null}
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </View>
      </Modal>

      {/* Language selector modal (Edit mode) */}
      <Modal visible={showLanguageModal} transparent animationType="slide" onRequestClose={() => setShowLanguageModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowLanguageModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>Langue principale</Text>
          <ScrollView style={styles.modalList}>
            {LANGUAGE_OPTIONS.map(opt => {
              const active = language === opt.value
              return (
                <TouchableOpacity
                  key={opt.value}
                  style={[styles.modalOption, active && styles.modalOptionActive]}
                  onPress={() => {
                    setLanguage(opt.value)
                    setShowLanguageModal(false)
                  }}
                >
                  <Text style={[styles.modalOptionText, active && styles.modalOptionTextActive]}>
                    {opt.flag} {opt.label}
                  </Text>
                  {active ? <Text style={styles.modalCheck}>✓</Text> : null}
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  kav: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc' },
  scroll: { padding: 16, paddingBottom: 36, gap: 16 },
  pageHeader: { gap: 4 },
  pageTitle: { fontSize: 22, fontWeight: '800', color: '#0f172a' },
  pageSubtitle: { fontSize: 13, color: '#64748b', lineHeight: 18 },
  editHeaderCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 12,
  },
  editHeaderTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  editHeaderTitleWrap: { flex: 1 },
  videoCountText: { fontSize: 13, color: '#64748b', marginTop: 2 },
  headerActionsRow: { flexDirection: 'row', gap: 8 },
  headerActionBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  headerActionText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  headerActionBtnIndigo: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#c7d2fe',
    backgroundColor: '#eef2ff',
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  headerActionTextIndigo: { fontSize: 12, fontWeight: '700', color: '#4338ca' },
  headerActionBtnDanger: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  headerActionTextDanger: { fontSize: 12, fontWeight: '700', color: '#dc2626' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 14 },
  sectionTitleNoMargin: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155', marginBottom: 6 },
  labelNoMargin: { fontSize: 13, fontWeight: '600', color: '#334155' },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8 },
  labelHintRight: { fontSize: 11, fontWeight: '600', color: '#4f46e5' },
  optionalTag: { fontWeight: '400', color: '#94a3b8' },
  helperText: { fontSize: 12, color: '#64748b', marginTop: -8, marginBottom: 14 },
  helperTextTop: { fontSize: 12, color: '#64748b', marginBottom: 10 },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
    marginBottom: 14,
  },
  monoInput: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12 },
  textArea: { height: 84, paddingTop: 10, textAlignVertical: 'top' },
  categoryList: { gap: 8, marginBottom: 16 },
  categoryCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#ffffff',
  },
  categoryCardActive: {
    borderColor: '#4f46e5',
    backgroundColor: '#eef2ff',
  },
  categoryEmoji: { fontSize: 22, marginTop: 1 },
  categoryInfo: { flex: 1 },
  categoryLabel: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  categoryLabelActive: { color: '#312e81' },
  categoryDesc: { fontSize: 12, color: '#64748b', marginTop: 2 },
  selectBtn: {
    height: 44,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  selectBtnText: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  selectChevron: { fontSize: 14, color: '#64748b' },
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
  chipActive: { borderColor: '#4f46e5', backgroundColor: '#4f46e5' },
  chipText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  chipTextActive: { color: '#ffffff', fontWeight: '700' },
  visibilityList: { gap: 8, marginBottom: 16 },
  visibilityCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#ffffff',
  },
  visibilityCardActive: {
    borderColor: '#4f46e5',
    backgroundColor: '#eef2ff',
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#94a3b8',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioOuterActive: { borderColor: '#4f46e5' },
  radioInner: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#4f46e5' },
  visibilityInfo: { flex: 1 },
  visibilityLabel: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  visibilityDesc: { fontSize: 12, color: '#64748b', marginTop: 2 },
  importDivider: { borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 14, marginBottom: 14 },
  importCheckBoxCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
  },
  importCheckBoxCardActive: {
    borderColor: '#4f46e5',
    backgroundColor: '#eef2ff',
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#94a3b8',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    backgroundColor: '#ffffff',
  },
  checkboxBoxActive: { borderColor: '#4f46e5', backgroundColor: '#4f46e5' },
  checkboxTick: { color: '#ffffff', fontSize: 12, fontWeight: '800' },
  importCheckTextWrap: { flex: 1 },
  importCheckTitle: { fontSize: 13, fontWeight: '600', color: '#1e293b' },
  importCheckDesc: { fontSize: 12, color: '#64748b', marginTop: 3 },
  primaryBtn: {
    height: 48,
    backgroundColor: '#4f46e5',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  savingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  secondaryBtn: {
    height: 42,
    backgroundColor: '#4f46e5',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  importBanner: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  importBannerText: { fontSize: 13, fontWeight: '700', color: '#312e81' },
  importBannerSub: { fontSize: 12, color: '#3730a3' },
  importBannerErr: { fontSize: 12, color: '#b91c1c', fontWeight: '600' },
  requeueAllBtn: {
    backgroundColor: '#16a34a',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  requeueAllBtnText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  emptySectionText: { fontSize: 13, color: '#94a3b8', textAlign: 'center', paddingVertical: 16 },
  videoList: { gap: 10 },
  videoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  videoPos: { width: 22, textAlign: 'center', fontSize: 12, fontWeight: '700', color: '#64748b' },
  videoInfo: { flex: 1 },
  videoTitle: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  videoMeta: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
  videoStatusPending: { fontSize: 11, color: '#b45309', marginTop: 2, fontWeight: '600' },
  pendingActionsRow: { flexDirection: 'row', gap: 12, marginTop: 4 },
  pendingEditText: { fontSize: 12, fontWeight: '600', color: '#4f46e5' },
  pendingRetryText: { fontSize: 12, fontWeight: '600', color: '#15803d' },
  inlineEditRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inlineEditInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 13,
    color: '#0f172a',
  },
  inlineOk: { fontSize: 12, fontWeight: '700', color: '#4f46e5' },
  inlineCancel: { fontSize: 12, color: '#64748b' },
  videoControls: { flexDirection: 'row', gap: 4 },
  iconCtrlBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCtrlText: { fontSize: 11, color: '#475569' },
  iconCtrlBtnDanger: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#fef2f2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCtrlDangerText: { fontSize: 12, fontWeight: '700', color: '#dc2626' },
  ctrlDisabled: { opacity: 0.35 },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  searchInput: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 10,
    fontSize: 13,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  searchLangInput: {
    width: 68,
    height: 40,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 8,
    fontSize: 13,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  searchOkBtn: {
    height: 40,
    paddingHorizontal: 14,
    backgroundColor: '#4f46e5',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchOkText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  addSearchBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#4f46e5',
  },
  addSearchBtnAdded: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  addSearchBtnText: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
  addSearchBtnTextAdded: { color: '#16a34a' },
  scheduleStatusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 8 },
  scheduleStatusText: { flex: 1, fontSize: 13, color: '#334155', fontWeight: '600' },
  scheduleStatusSuccess: { flex: 1, fontSize: 13, color: '#15803d', fontWeight: '600' },
  clearScheduleText: { fontSize: 12, color: '#dc2626', fontWeight: '600', textDecorationLine: 'underline' },
  presetRow: { flexDirection: 'row', gap: 8, marginBottom: 12, marginTop: -6 },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  presetChipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  shareLinkWrap: { gap: 4 },
  inlineErrText: { fontSize: 12, color: '#dc2626', marginTop: 8, fontWeight: '600' },
  inlineOkText: { fontSize: 12, color: '#16a34a', marginTop: 8, fontWeight: '600' },
  dangerCard: {
    backgroundColor: '#fff5f5',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  dangerTitle: { fontSize: 14, fontWeight: '800', color: '#991b1b', marginBottom: 4 },
  dangerDesc: { fontSize: 12, color: '#b91c1c', marginBottom: 12 },
  deleteBtn: {
    height: 44,
    backgroundColor: '#dc2626',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  disabledBtn: { opacity: 0.55 },
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: '#fecaca' },
  errorText: { color: '#b91c1c', fontSize: 13, fontWeight: '600' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 28,
    maxHeight: '65%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    backgroundColor: '#e2e8f0',
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 14,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a', marginBottom: 12 },
  modalList: { maxHeight: 360 },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  modalOptionActive: { backgroundColor: '#eef2ff' },
  modalOptionText: { fontSize: 15, color: '#1e293b', fontWeight: '500' },
  modalOptionTextActive: { color: '#4338ca', fontWeight: '700' },
  modalCheck: { fontSize: 15, fontWeight: '800', color: '#4338ca' },
})
