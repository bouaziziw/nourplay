import React, { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, ScrollView,
  Share, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AuthContext } from '../../hooks/useAuth'
import { OptimizedImage, prefetchImages } from '../../components/OptimizedImage'
import { TvFocusable } from '../../components/TvFocusable'
import { TvTextInput } from '../../components/TvTextInput'
import { TV_THEME, useIsTV } from '../../utils/tv'
import {
  api,
  PlaylistAccess,
  PlaylistDetail,
  PlaylistImportJob,
  PlaylistVideo,
  VideoSearchResult,
  AccountLimits,
  ProfileSummary,
} from '../../api'
import type { RootStackParamList } from '../../navigation/AppNavigator'
import { getAuthErrorMessage } from '../../utils/authError'
import { isMoveBlockedByLimit, isPlaylistLimitReached, playlistCountFor } from '../../utils/accountLimits'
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
const PAGE_SIZE = 30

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

interface VideoRowProps {
  pv: PlaylistVideo
  index: number
  totalCount: number
  isEditingTitle: boolean
  editedTitle: string
  removing: boolean
  approving: boolean
  approvingAny: boolean
  onChangeEditedTitle: (val: string) => void
  onStartEditTitle: (videoId: string, currentTitle: string) => void
  onCancelEditTitle: () => void
  onSaveTitle: (videoId: string) => void
  onApproveVideo: (videoId: string) => void
  onMoveVideo: (videoId: string, direction: -1 | 1) => void
  onRemoveVideo: (videoId: string) => void
}

const PlaylistVideoRow = memo(function PlaylistVideoRow({
  pv,
  index,
  totalCount,
  isEditingTitle,
  editedTitle,
  removing,
  approving,
  approvingAny,
  onChangeEditedTitle,
  onStartEditTitle,
  onCancelEditTitle,
  onSaveTitle,
  onApproveVideo,
  onMoveVideo,
  onRemoveVideo,
}: VideoRowProps) {
  if (!pv?.video) return null
  return (
    <View style={styles.videoRow}>
      <Text style={styles.videoPos}>{index + 1}</Text>
      {pv.video.thumbnailUrl ? (
        <OptimizedImage
          uri={pv.video.thumbnailUrl}
          style={styles.videoThumb}
          recyclingKey={pv.video.id}
        />
      ) : (
        <View style={[styles.videoThumb, styles.videoThumbPlaceholder]}>
          <Text style={styles.videoThumbEmoji}>🎥</Text>
        </View>
      )}
      <View style={styles.videoInfo}>
        {isEditingTitle ? (
          <View style={styles.inlineEditRow}>
            <TvTextInput
              style={styles.inlineEditInput}
              value={editedTitle}
              onChangeText={onChangeEditedTitle}
              maxLength={200}
              autoFocus
              focusColor={TV_THEME.brandBlue}
            />
            <TvFocusable focusColor={TV_THEME.brandBlue} onPress={() => onSaveTitle(pv.video.id)}>
              <Text style={styles.inlineOk}>OK</Text>
            </TvFocusable>
            <TvFocusable focusColor={TV_THEME.brandBlue} onPress={onCancelEditTitle}>
              <Text style={styles.inlineCancel}>Annuler</Text>
            </TvFocusable>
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
            <TvFocusable focusColor={TV_THEME.brandBlue} onPress={() => onStartEditTitle(pv.video.id, pv.video.title)}>
              <Text style={styles.pendingEditText}>Modifier</Text>
            </TvFocusable>
            <TvFocusable
              focusColor={TV_THEME.brandBlue}
              disabled={approvingAny}
              onPress={() => onApproveVideo(pv.video.id)}
            >
              <Text style={styles.pendingRetryText}>
                {approving ? 'Relance…' : 'Relancer'}
              </Text>
            </TvFocusable>
          </View>
        ) : null}
      </View>
      <View style={styles.videoControls}>
        <TvFocusable
          style={[styles.iconCtrlBtn, index === 0 && styles.ctrlDisabled]}
          focusColor={TV_THEME.brandBlue}
          onPress={() => onMoveVideo(pv.video.id, -1)}
          disabled={index === 0}
          accessibilityLabel={`Monter ${pv.video.title}`}
        >
          <Text style={styles.iconCtrlText}>▲</Text>
        </TvFocusable>
        <TvFocusable
          style={[styles.iconCtrlBtn, index === totalCount - 1 && styles.ctrlDisabled]}
          focusColor={TV_THEME.brandBlue}
          onPress={() => onMoveVideo(pv.video.id, 1)}
          disabled={index === totalCount - 1}
          accessibilityLabel={`Descendre ${pv.video.title}`}
        >
          <Text style={styles.iconCtrlText}>▼</Text>
        </TvFocusable>
        <TvFocusable
          style={[styles.iconCtrlBtnDanger, removing && styles.ctrlDisabled]}
          focusColor={TV_THEME.danger}
          onPress={() => onRemoveVideo(pv.video.id)}
          disabled={removing}
          accessibilityLabel={`Retirer ${pv.video.title}`}
        >
          <Text style={styles.iconCtrlDangerText}>✕</Text>
        </TvFocusable>
      </View>
    </View>
  )
})

export default function ParentPlaylistEditScreen({ route, navigation }: Props) {
  const playlistId = route.params?.playlistId
  const initialImportJobId = route.params?.importJobId
  const importResult = route.params?.importResult
  const isEditing = Boolean(playlistId)
  const auth = useContext(AuthContext)
  const isTV = useIsTV()

  // Create mode: a playlist must belong to a profile, and each profile has a playlist quota.
  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [limits, setLimits] = useState<AccountLimits | null>(null)
  const [profileId, setProfileId] = useState<string>('')
  // Profile the playlist belongs to on the server: only moving elsewhere consumes another profile's quota.
  const [originalProfileId, setOriginalProfileId] = useState<string>('')
  const [metaLoading, setMetaLoading] = useState(!isEditing)
  const [metaError, setMetaError] = useState('')

  useEffect(() => {
    if (!auth?.token) return
    let cancelled = false
    setMetaLoading(true)
    setMetaError('')
    Promise.all([api.users.profiles(auth.token), api.users.getLimits(auth.token)])
      .then(([p, l]) => {
        if (cancelled) return
        setProfiles(p)
        setLimits(l)
        // En modification, on garde le profil de la playlist (chargé séparément) ; en création, le 1er profil.
        if (!isEditing) setProfileId(current => (p.some(x => x.id === current) ? current : (p[0]?.id ?? '')))
        // No profile yet: creating a playlist is blocked, send the user to profile creation.
        if (p.length === 0 && !isEditing) navigation.replace('ParentProfileEdit', { fromPlaylist: true })
      })
      .catch(e => {
        if (!cancelled) setMetaError(getAuthErrorMessage(e, 'Impossible de charger vos profils.'))
      })
      .finally(() => {
        if (!cancelled) setMetaLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isEditing, auth?.token, navigation])

  const playlistLimitReached = isPlaylistLimitReached(limits, profileId)

  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null)
  const [videos, setVideos] = useState<PlaylistVideo[]>([])
  const [totalVideos, setTotalVideos] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [playlistFilterQ, setPlaylistFilterQ] = useState('')
  const [appliedFilterQ, setAppliedFilterQ] = useState('')

  const [loading, setLoading] = useState(isEditing)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const [showMetaForm, setShowMetaForm] = useState(false)

  // Async background import state
  const [importJob, setImportJob] = useState<PlaylistImportJob | null>(null)
  const [showImportErrors, setShowImportErrors] = useState(false)
  const [importActionLoading, setImportActionLoading] = useState(false)
  const [editImportUrl, setEditImportUrl] = useState('')
  const [startingEditImport, setStartingEditImport] = useState(false)

  // Core metadata
  const [name, setName] = useState(route.params?.playlistName ?? '')
  const [category, setCategory] = useState('stories')
  const [language, setLanguage] = useState('fr')
  const [description, setDescription] = useState('')
  const [targetAgeGroup, setTargetAgeGroup] = useState<string[]>([])
  const [visibility, setVisibility] = useState<'PRIVATE' | 'SHARED_USERS' | 'SHARED_LINK'>('PRIVATE')
  const [showLanguageModal, setShowLanguageModal] = useState(false)
  const [showCategoryModal, setShowCategoryModal] = useState(false)

  // External playlist/channel/video import (Create mode)
  const [externalPlaylistUrl, setExternalPlaylistUrl] = useState('')
  const [importExternalPlaylist, setImportExternalPlaylist] = useState(false)

  // Schedule
  const [scheduleValue, setScheduleValue] = useState('')
  const [scheduling, setScheduling] = useState(false)
  const [scheduleResult, setScheduleResult] = useState<string | null | undefined>(undefined)
  const [scheduleError, setScheduleError] = useState('')

  // Sharing
  const [shareEmail, setShareEmail] = useState('')
  const [shareRole, setShareRole] = useState<'VIEWER' | 'EDITOR'>('VIEWER')
  const [sharing, setSharing] = useState(false)
  const [shareResult, setShareResult] = useState<PlaylistAccess | null>(null)
  const [shareError, setShareError] = useState('')
  const [shareLink, setShareLink] = useState('')
  const [generatingLink, setGeneratingLink] = useState(false)

  // Video search & management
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

  const prefetchThumbnails = useCallback((items: PlaylistVideo[]) => {
    prefetchImages(items.map(pv => pv.video.thumbnailUrl), 10)
  }, [])

  const loadVideosPage = useCallback(async (page: number, q: string, append: boolean) => {
    if (!auth?.token || !playlistId) return
    if (append) setLoadingMore(true)
    try {
      const res = await api.playlists.getVideos(auth.token, playlistId, {
        page,
        limit: PAGE_SIZE,
        q: q.trim() || undefined,
      })
      prefetchThumbnails(res.items)
      setVideos(prev => (append ? [...prev, ...res.items.filter(item => !prev.some(p => p.video.id === item.video.id))] : res.items))
      setTotalVideos(res.total)
      setCurrentPage(res.page)
      setTotalPages(res.pages)
    } catch (e) {
      if (!append) setError(getAuthErrorMessage(e, 'Impossible de charger les vidéos.'))
    } finally {
      if (append) setLoadingMore(false)
    }
  }, [auth?.token, playlistId, prefetchThumbnails])

  const loadPlaylist = useCallback(async () => {
    if (!auth?.token || !playlistId) return
    setLoading(true)
    setError('')
    try {
      const [pl, videosPage, jobs] = await Promise.all([
        api.playlists.getById(auth.token, playlistId, { page: 1, limit: 1 }),
        api.playlists.getVideos(auth.token, playlistId, { page: 1, limit: PAGE_SIZE, q: appliedFilterQ.trim() || undefined }),
        api.playlists.listImportJobs(auth.token, playlistId).catch(() => [] as PlaylistImportJob[]),
      ])
      setPlaylist(pl)
      setProfileId(pl.profileId ?? '')
      setOriginalProfileId(pl.profileId ?? '')
      setVideos(videosPage.items)
      setTotalVideos(videosPage.total)
      setCurrentPage(videosPage.page)
      setTotalPages(videosPage.pages)
      prefetchThumbnails(videosPage.items)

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
      if (initialImportJobId) {
        const match = jobs.find(j => j.id === initialImportJobId)
        if (match) setImportJob(match)
        else {
          const single = await api.playlists.getImportJob(auth.token, initialImportJobId).catch(() => null)
          if (single) setImportJob(single)
        }
      } else if (jobs.length > 0 && ['QUEUED', 'PROCESSING', 'PAUSED', 'FAILED'].includes(jobs[0].status)) {
        setImportJob(jobs[0])
      }
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de charger la playlist.'))
    } finally {
      setLoading(false)
    }
  }, [auth?.token, playlistId, appliedFilterQ, initialImportJobId, prefetchThumbnails])

  useEffect(() => {
    if (isEditing) {
      void loadPlaylist()
    }
  }, [isEditing, loadPlaylist])

  // Poll active import job every 2 seconds and refresh first video page incrementally
  const prevImportedRef = useRef(0)
  const activeImportJobId = importJob?.id
  const activeImportJobStatus = importJob?.status
  useEffect(() => {
    if (!auth?.token || !activeImportJobId) return
    if (activeImportJobStatus !== 'QUEUED' && activeImportJobStatus !== 'PROCESSING') return

    const timer = setInterval(() => {
      void api.playlists.getImportJob(auth.token!, activeImportJobId)
        .then(updated => {
          setImportJob(updated)
          if (updated.importedVideos > prevImportedRef.current || updated.status === 'COMPLETED') {
            prevImportedRef.current = updated.importedVideos
            void loadVideosPage(1, appliedFilterQ, false)
          }
        })
        .catch(() => {})
    }, 2000)

    return () => clearInterval(timer)
  }, [auth?.token, activeImportJobId, activeImportJobStatus, appliedFilterQ, loadVideosPage])

  const handleLoadMore = () => {
    if (loadingMore || currentPage >= totalPages) return
    void loadVideosPage(currentPage + 1, appliedFilterQ, true)
  }

  const toggleAge = (value: string) => {
    setTargetAgeGroup(prev => (prev.includes(value) ? prev.filter(v => v !== value) : [...prev, value]))
  }

  const handleCreate = async () => {
    if (!auth?.token || saving) return
    if (!profileId) {
      setError('Créez d’abord un profil : une playlist doit être rattachée à un profil.')
      return
    }
    if (playlistLimitReached) return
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
        profileId,
        name: trimmedName,
        description: packedDesc || undefined,
        visibility,
        targetAgeGroup,
        languages: language ? [language] : ['fr'],
        ...(importExternalPlaylist && trimmedUrl
          ? {
              importExternalPlaylist: true,
              externalPlaylistUrl: trimmedUrl,
              asyncImport: true,
              batchSize: 25,
            }
          : {}),
      })
      navigation.replace('ParentPlaylistEdit', {
        playlistId: pl.id,
        playlistName: pl.name,
        importJobId: pl.importJob?.id,
      })
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Une erreur est survenue.'))
      setSaving(false)
    }
  }

  const handleStartEditImport = async () => {
    if (!auth?.token || !playlistId || startingEditImport) return
    const trimmed = editImportUrl.trim()
    if (!isValidExternalPlaylistUrl(trimmed)) {
      setError('Entrez une URL valide commençant par http:// ou https:// (YouTube, Vimeo, Dailymotion).')
      return
    }
    setError('')
    setStartingEditImport(true)
    try {
      const job = await api.playlists.startImport(auth.token, playlistId, {
        externalPlaylistUrl: trimmed,
        batchSize: 25,
      })
      prevImportedRef.current = job.importedVideos
      setImportJob(job)
      setEditImportUrl('')
      if (job.importedVideos > 0 || job.status === 'COMPLETED') {
        void loadVideosPage(1, appliedFilterQ, false)
      }
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de démarrer l’importation.'))
    } finally {
      setStartingEditImport(false)
    }
  }

  const handleImportJobAction = async (action: 'cancel' | 'pause' | 'resume') => {
    if (!auth?.token || !importJob || importActionLoading) return
    setImportActionLoading(true)
    try {
      const updated = action === 'cancel'
        ? await api.playlists.cancelImportJob(auth.token, importJob.id)
        : action === 'pause'
          ? await api.playlists.pauseImportJob(auth.token, importJob.id)
          : await api.playlists.resumeImportJob(auth.token, importJob.id)
      setImportJob(updated)
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Action impossible sur cet import.'))
    } finally {
      setImportActionLoading(false)
    }
  }

  const handleSaveMeta = async () => {
    if (!auth?.token || !playlistId || saving) return
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Le nom de la playlist est obligatoire.')
      return
    }
    if (!profileId) {
      setError('Choisissez un profil : une playlist doit être rattachée à un profil.')
      return
    }
    if (isMoveBlockedByLimit(limits, profileId, originalProfileId)) {
      setError(`Limite atteinte : ${limits?.playlists.max} playlists maximum par profil. Passez à Premium.`)
      return
    }
    setError('')
    setSaving(true)
    try {
      const packedDesc = packPlaylistDescription(category, description)
      await api.playlists.update(auth.token, playlistId, {
        profileId,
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
                navigation.navigate('ParentTabs')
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
      await loadVideosPage(1, appliedFilterQ, false)
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible d’ajouter la vidéo.'))
    } finally {
      setAddingVideoId(null)
    }
  }

  const handleRemoveVideo = useCallback(async (videoId: string) => {
    if (!auth?.token || !playlistId) return
    setRemovingVideoId(videoId)
    setError('')
    try {
      await api.playlists.removeVideo(auth.token, playlistId, videoId)
      setVideos(prev => prev.filter(pv => pv.video.id !== videoId))
      setTotalVideos(t => Math.max(0, t - 1))
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de retirer la vidéo.'))
    } finally {
      setRemovingVideoId(null)
    }
  }, [auth?.token, playlistId])

  const handleApproveVideo = useCallback(async (videoId: string) => {
    if (!auth?.token) return
    setApprovingVideoId(videoId)
    setError('')
    try {
      await api.videos.approveSubmission(auth.token, videoId)
      await loadVideosPage(1, appliedFilterQ, false)
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de lancer la validation de cette vidéo.'))
    } finally {
      setApprovingVideoId(null)
    }
  }, [auth?.token, appliedFilterQ, loadVideosPage])

  const handleApprovePlaylist = async () => {
    if (!auth?.token || !playlistId) return
    setApprovingPlaylist(true)
    setError('')
    try {
      const { queued } = await api.videos.approvePlaylistSubmissions(auth.token, playlistId)
      await loadVideosPage(1, appliedFilterQ, false)
      if (queued <= 0) {
        setError('Aucune vidéo en attente à envoyer en validation.')
      }
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de lancer la validation des vidéos.'))
    } finally {
      setApprovingPlaylist(false)
    }
  }

  const handleSaveVideoTitle = useCallback(async (videoId: string) => {
    if (!auth?.token || !editedVideoTitle.trim()) return
    setError('')
    try {
      const updated = await api.videos.updateSubmission(auth.token, videoId, { title: editedVideoTitle.trim() })
      setVideos(current => current.map(item => (item.video.id === videoId
        ? { ...item, video: { ...item.video, title: updated.title } }
        : item)))
      setEditingVideoId(null)
      setEditedVideoTitle('')
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Impossible de modifier cette vidéo.'))
    }
  }, [auth?.token, editedVideoTitle])

  const moveVideo = useCallback(async (videoId: string, direction: -1 | 1) => {
    if (!auth?.token || !playlistId) return
    const idx = videos.findIndex(pv => pv.video.id === videoId)
    const newIdx = idx + direction
    if (idx < 0 || newIdx < 0 || newIdx >= videos.length) return
    const newOrder = [...videos]
    ;[newOrder[idx], newOrder[newIdx]] = [newOrder[newIdx], newOrder[idx]]
    const videoIds = newOrder.map(pv => pv.video.id)
    setVideos(newOrder.map((pv, i) => ({ ...pv, position: i })))
    try {
      await api.playlists.reorderVideos(auth.token, playlistId, videoIds)
    } catch {
      void loadVideosPage(1, appliedFilterQ, false)
    }
  }, [auth?.token, playlistId, videos, appliedFilterQ, loadVideosPage])

  const selectedLangBadge = getLanguageBadge(language)
  const selectedCatObj = PLAYLIST_CATEGORIES.find(c => c.id === category) ?? PLAYLIST_CATEGORIES[PLAYLIST_CATEGORIES.length - 1]
  const playlistVideoIds = useMemo(() => new Set(videos.map(pv => pv.video.id)), [videos])
  const pendingValidationVideos = useMemo(
    () => videos.filter(pv => pv.video.validationStatus === 'PENDING'),
    [videos],
  )

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1c90d8" />
      </View>
    )
  }

  // ── CREATE MODE ────────────────────────────────────────────────────────────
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

            {metaError ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{metaError}</Text>
              </View>
            ) : null}

            <View style={styles.card}>
              <Text style={styles.label}>Profil *</Text>
              <View style={styles.categoryList}>
                {profiles.map(p => {
                  const selected = profileId === p.id
                  const count = playlistCountFor(limits, p.id)
                  const max = limits?.playlists.max
                  return (
                    <TvFocusable
                      key={p.id}
                      focusColor={TV_THEME.brandBlue}
                      hasTVPreferredFocus={isTV && selected}
                      style={[styles.categoryCard, selected && styles.categoryCardActive]}
                      onPress={() => setProfileId(p.id)}
                      activeOpacity={0.8}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                    >
                      <View style={styles.categoryInfo}>
                        <Text style={[styles.categoryLabel, selected && styles.categoryLabelActive]}>{p.displayName}</Text>
                        {max != null ? <Text style={styles.categoryDesc}>{count}/{max} playlists</Text> : null}
                      </View>
                    </TvFocusable>
                  )
                })}
              </View>

              {playlistLimitReached ? (
                <View style={styles.errorBox} accessibilityRole="alert">
                  <Text style={styles.errorText}>
                    Limite atteinte : {limits?.playlists.max} playlists maximum par profil. Passez à Premium.
                  </Text>
                </View>
              ) : null}

              <Text style={styles.label}>Nom de la playlist *</Text>
              <TvTextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                maxLength={100}
                placeholder="Ex : Histoires du soir & Prophètes, Safari des animaux..."
                placeholderTextColor="#9ca3af"
                focusColor={TV_THEME.brandBlue}
              />

              <View style={styles.labelRow}>
                <Text style={styles.labelNoMargin}>Catégorie thématique *</Text>
                <Text style={styles.labelHintRight}>Définit le style et le classement</Text>
              </View>
              <View style={styles.categoryList}>
                {PLAYLIST_CATEGORIES.map(cat => {
                  const selected = category === cat.id
                  return (
                    <TvFocusable
                      key={cat.id}
                      focusColor={TV_THEME.brandBlue}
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
                    </TvFocusable>
                  )
                })}
              </View>

              <Text style={styles.label}>Langue de la playlist *</Text>
              <TvFocusable
                style={styles.selectBtn}
                focusColor={TV_THEME.brandBlue}
                onPress={() => setShowLanguageModal(true)}
                activeOpacity={0.8}
              >
                <Text style={styles.selectBtnText}>
                  {selectedLangBadge.flag} {selectedLangBadge.label}
                </Text>
                <Text style={styles.selectChevron}>▾</Text>
              </TvFocusable>

              <Text style={styles.label}>
                Description <Text style={styles.optionalTag}>(optionnel)</Text>
              </Text>
              <TvTextInput
                style={[styles.input, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                maxLength={500}
                multiline
                numberOfLines={3}
                placeholder="Présentez le contenu et les thèmes abordés dans cette playlist…"
                placeholderTextColor="#9ca3af"
                focusColor={TV_THEME.brandBlue}
              />

              <Text style={styles.label}>Tranches d&apos;âge cibles</Text>
              <View style={styles.chipRow}>
                {AGE_GROUPS.map(g => {
                  const active = targetAgeGroup.includes(g.value)
                  return (
                    <TvFocusable
                      key={g.value}
                      focusColor={TV_THEME.brandBlue}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => toggleAge(g.value)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{g.label} ans</Text>
                    </TvFocusable>
                  )
                })}
              </View>

              <Text style={styles.label}>Visibilité</Text>
              <View style={styles.visibilityList}>
                {VISIBILITY_OPTIONS.map(v => {
                  const active = visibility === v.value
                  return (
                    <TvFocusable
                      key={v.value}
                      focusColor={TV_THEME.brandBlue}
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
                    </TvFocusable>
                  )
                })}
              </View>

              <View style={styles.importDivider}>
                <Text style={styles.label}>
                  URL d’une playlist, chaîne ou vidéo (YouTube, Vimeo, Dailymotion...){' '}
                  <Text style={styles.optionalTag}>(optionnel)</Text>
                </Text>
                <TvTextInput
                  style={styles.input}
                  value={externalPlaylistUrl}
                  onChangeText={val => {
                    const hadValue = Boolean(externalPlaylistUrl.trim())
                    setExternalPlaylistUrl(val)
                    if (!val.trim()) {
                      setImportExternalPlaylist(false)
                    } else if (!hadValue) {
                      setImportExternalPlaylist(true)
                    }
                  }}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="https://www.youtube.com/@chaine ou lien de playlist/vidéo"
                  placeholderTextColor="#9ca3af"
                  focusColor={TV_THEME.brandBlue}
                />

                {externalPlaylistUrl.trim() ? (
                  <TvFocusable
                    style={[styles.importCheckBoxCard, importExternalPlaylist && styles.importCheckBoxCardActive]}
                    focusColor={TV_THEME.brandBlue}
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
                        Importer les vidéos en tâche de fond (par lots)
                      </Text>
                      <Text style={styles.importCheckDesc}>
                        Compatible avec les grandes playlists sans figer l’application. Suivi temps réel, pause et annulation disponibles.
                      </Text>
                    </View>
                  </TvFocusable>
                ) : null}
              </View>

              <TvFocusable
                style={[styles.primaryBtn, (saving || playlistLimitReached || metaLoading || !profileId) && styles.disabledBtn]}
                focusColor={TV_THEME.gold}
                onPress={() => { void handleCreate() }}
                disabled={saving || playlistLimitReached || metaLoading || !profileId}
                activeOpacity={0.85}
              >
                {saving ? (
                  <View style={styles.savingRow}>
                    <ActivityIndicator color="#fff" size="small" />
                    <Text style={styles.primaryBtnText}>Création en cours...</Text>
                  </View>
                ) : (
                  <Text style={styles.primaryBtnText}>Créer et organiser les vidéos →</Text>
                )}
              </TvFocusable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>

        <Modal visible={showLanguageModal} transparent animationType="slide" onRequestClose={() => setShowLanguageModal(false)}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowLanguageModal(false)} />
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Langue de la playlist</Text>
            <ScrollView style={styles.modalList}>
              {LANGUAGE_OPTIONS.map(opt => {
                const active = language === opt.value
                return (
                  <TvFocusable
                    key={opt.value}
                    style={[styles.modalOption, active && styles.modalOptionActive]}
                    focusColor={TV_THEME.gold}
                    hasTVPreferredFocus={isTV && active}
                    onPress={() => {
                      setLanguage(opt.value)
                      setShowLanguageModal(false)
                    }}
                  >
                    <Text style={[styles.modalOptionText, active && styles.modalOptionTextActive]}>
                      {opt.flag} {opt.label}
                    </Text>
                    {active ? <Text style={styles.modalCheck}>✓</Text> : null}
                  </TvFocusable>
                )
              })}
            </ScrollView>
            <TvFocusable style={styles.modalCloseBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowLanguageModal(false)}>
              <Text style={styles.modalCloseBtnText}>Fermer</Text>
            </TvFocusable>
          </View>
        </Modal>
      </SafeAreaView>
    )
  }

  // ── EDIT MODE (Virtualized FlatList + Async Import Progress) ───────────────
  const importPercent = importJob && importJob.totalVideos > 0
    ? Math.min(100, Math.round((importJob.processedVideos / importJob.totalVideos) * 100))
    : importJob?.status === 'COMPLETED' ? 100 : 0

  const listHeader = (
    <View style={styles.headerSections}>
      <View style={styles.editHeaderCard}>
        <View style={styles.editHeaderTop}>
          <View style={styles.editHeaderTitleWrap}>
            <Text style={styles.pageTitle} numberOfLines={1}>{playlist?.name ?? name}</Text>
            <Text style={styles.videoCountText}>
              {totalVideos} vidéo{totalVideos !== 1 ? 's' : ''}
            </Text>
          </View>
        </View>
        <View style={styles.headerActionsRow}>
          <TvFocusable
            style={[styles.headerActionBtn, duplicating && styles.disabledBtn]}
            focusColor={TV_THEME.brandBlue}
            onPress={() => { void handleDuplicate() }}
            disabled={duplicating}
            activeOpacity={0.8}
          >
            <Text style={styles.headerActionText}>{duplicating ? '…' : 'Dupliquer'}</Text>
          </TvFocusable>
          <TvFocusable
            style={styles.headerActionBtnIndigo}
            focusColor={TV_THEME.brandBlue}
            onPress={() => navigation.navigate('ParentPlaylistDetail', {
              playlistId: playlistId!,
              playlistName: name.trim() || playlist?.name || '',
            })}
            activeOpacity={0.8}
          >
            <Text style={styles.headerActionTextIndigo}>Aperçu</Text>
          </TvFocusable>
          <TvFocusable
            style={[styles.headerActionBtnDanger, deleting && styles.disabledBtn]}
            focusColor={TV_THEME.danger}
            onPress={confirmDelete}
            disabled={deleting}
            activeOpacity={0.8}
          >
            <Text style={styles.headerActionTextDanger}>{deleting ? '…' : 'Supprimer'}</Text>
          </TvFocusable>
        </View>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {importJob ? (
        <View style={styles.importProgressCard}>
          <View style={styles.importProgressHeader}>
            <Text style={styles.importProgressTitle}>
              {importJob.status === 'COMPLETED'
                ? '✓ Importation terminée'
                : importJob.status === 'CANCELLED'
                  ? 'Importation annulée'
                  : importJob.status === 'PAUSED'
                    ? 'Importation en pause'
                    : importJob.status === 'FAILED'
                      ? 'Importation interrompue'
                      : 'Importation en cours par lots…'}
            </Text>
            <Text style={styles.importPercentText}>{importPercent}%</Text>
          </View>

          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${importPercent}%` }]} />
          </View>

          <Text style={styles.importStatsText}>
            {importJob.processedVideos}/{importJob.totalVideos || '?'} traitées · {importJob.importedVideos} ajoutées · {importJob.duplicateVideos} doublons · {importJob.failedVideos + importJob.skippedVideos} ignorées/erreurs
          </Text>

          {importJob.lastError ? (
            <Text style={styles.importBannerErr}>{importJob.lastError}</Text>
          ) : null}

          <View style={styles.importActionsRow}>
            {(importJob.status === 'QUEUED' || importJob.status === 'PROCESSING') ? (
              <>
                <TvFocusable
                  style={styles.importCtrlBtn}
                  focusColor={TV_THEME.gold}
                  onPress={() => { void handleImportJobAction('pause') }}
                  disabled={importActionLoading}
                >
                  <Text style={styles.importCtrlBtnText}>⏸ Pause</Text>
                </TvFocusable>
                <TvFocusable
                  style={styles.importCtrlBtnDanger}
                  focusColor="#dc2626"
                  onPress={() => { void handleImportJobAction('cancel') }}
                  disabled={importActionLoading}
                >
                  <Text style={styles.importCtrlBtnDangerText}>✕ Annuler</Text>
                </TvFocusable>
              </>
            ) : null}
            {(importJob.status === 'PAUSED' || importJob.status === 'FAILED' || importJob.status === 'CANCELLED') ? (
              <TvFocusable
                style={styles.importCtrlBtnPrimary}
                focusColor={TV_THEME.gold}
                onPress={() => { void handleImportJobAction('resume') }}
                disabled={importActionLoading}
              >
                <Text style={styles.importCtrlBtnPrimaryText}>▶ Reprendre</Text>
              </TvFocusable>
            ) : null}
            {Array.isArray(importJob.errors) && importJob.errors.length > 0 ? (
              <TvFocusable
                style={styles.importCtrlBtn}
                focusColor={TV_THEME.brandBlue}
                onPress={() => setShowImportErrors(v => !v)}
              >
                <Text style={styles.importCtrlBtnText}>
                  {showImportErrors ? 'Masquer erreurs' : `Erreurs (${importJob.errors.length})`}
                </Text>
              </TvFocusable>
            ) : null}
          </View>

          {showImportErrors && Array.isArray(importJob.errors) && importJob.errors.length > 0 ? (
            <View style={styles.importErrorsBox}>
              {importJob.errors.slice(0, 10).map((errItem, idx) => (
                <Text key={`${errItem.externalId}-${idx}`} style={styles.importErrorRow}>
                  • {errItem.title || errItem.externalId} : {errItem.reason}
                </Text>
              ))}
            </View>
          ) : null}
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
        </View>
      ) : null}

      {/* Collapsible Metadata Card */}
      <View style={styles.card}>
        <TvFocusable
          style={styles.collapseHeader}
          focusColor={TV_THEME.brandBlue}
          onPress={() => setShowMetaForm(v => !v)}
          activeOpacity={0.8}
        >
          <Text style={styles.sectionTitleNoMargin}>Informations &amp; Paramètres</Text>
          <Text style={styles.collapseChevron}>{showMetaForm ? '▲' : '▼'}</Text>
        </TvFocusable>

        {showMetaForm ? (
          <View style={styles.collapseBody}>
            <Text style={styles.label}>Profil *</Text>
            <View style={styles.categoryList}>
              {profiles.map(p => {
                const selected = profileId === p.id
                const count = playlistCountFor(limits, p.id)
                const max = limits?.playlists.max
                const full = isMoveBlockedByLimit(limits, p.id, originalProfileId)
                return (
                  <TvFocusable
                    key={p.id}
                    focusColor={TV_THEME.brandBlue}
                    style={[styles.categoryCard, selected && styles.categoryCardActive, full && styles.disabledBtn]}
                    onPress={() => { if (!full) setProfileId(p.id) }}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, disabled: full }}
                    accessibilityHint={full ? 'Profil plein : limite de playlists atteinte' : undefined}
                  >
                    <View style={styles.categoryInfo}>
                      <Text style={[styles.categoryLabel, selected && styles.categoryLabelActive]}>{p.displayName}</Text>
                      {max != null ? <Text style={styles.categoryDesc}>{count}/{max} playlists{full ? ' · plein' : ''}</Text> : null}
                    </View>
                  </TvFocusable>
                )
              })}
            </View>

            <Text style={styles.label}>Nom</Text>
            <TvTextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              maxLength={100}
              placeholder="Nom de la playlist"
              placeholderTextColor="#9ca3af"
              focusColor={TV_THEME.brandBlue}
            />

            <Text style={styles.label}>Description</Text>
            <TvTextInput
              style={[styles.input, styles.textArea]}
              value={description}
              onChangeText={setDescription}
              maxLength={500}
              multiline
              numberOfLines={2}
              placeholder="Courte description..."
              placeholderTextColor="#9ca3af"
              focusColor={TV_THEME.brandBlue}
            />

            <Text style={styles.label}>Catégorie thématique</Text>
            <TvFocusable style={styles.selectBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowCategoryModal(true)}>
              <Text style={styles.selectBtnText}>{selectedCatObj.emoji} {selectedCatObj.label}</Text>
              <Text style={styles.selectChevron}>▾</Text>
            </TvFocusable>

            <Text style={styles.label}>Langue principale</Text>
            <TvFocusable style={styles.selectBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowLanguageModal(true)}>
              <Text style={styles.selectBtnText}>{selectedLangBadge.flag} {selectedLangBadge.label}</Text>
              <Text style={styles.selectChevron}>▾</Text>
            </TvFocusable>

            <Text style={styles.label}>Visibilité</Text>
            <View style={styles.chipRow}>
              {VISIBILITY_OPTIONS.map(opt => {
                const active = visibility === opt.value
                return (
                  <TvFocusable
                    key={opt.value}
                    focusColor={TV_THEME.brandBlue}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setVisibility(opt.value)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt.label}</Text>
                  </TvFocusable>
                )
              })}
            </View>

            <Text style={styles.label}>Âges cibles</Text>
            <View style={styles.chipRow}>
              {AGE_GROUPS.map(g => {
                const active = targetAgeGroup.includes(g.value)
                return (
                  <TvFocusable
                    key={g.value}
                    focusColor={TV_THEME.brandBlue}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => toggleAge(g.value)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{g.label}</Text>
                  </TvFocusable>
                )
              })}
            </View>

            <TvFocusable
              style={[styles.primaryBtn, saving && styles.disabledBtn]}
              focusColor={TV_THEME.gold}
              onPress={() => { void handleSaveMeta() }}
              disabled={saving}
            >
              {saving
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.primaryBtnText}>{saved ? '✓ Sauvegardé' : 'Sauvegarder'}</Text>}
            </TvFocusable>
          </View>
        ) : null}
      </View>

      {/* Videos Header + Filter */}
      <View style={styles.cardHeaderOnly}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitleNoMargin}>Vidéos ({totalVideos})</Text>
          {pendingValidationVideos.length > 0 ? (
            <TvFocusable
              style={[styles.requeueAllBtn, (approvingPlaylist || Boolean(approvingVideoId)) && styles.disabledBtn]}
              focusColor={TV_THEME.gold}
              onPress={() => { void handleApprovePlaylist() }}
              disabled={approvingPlaylist || Boolean(approvingVideoId)}
            >
              <Text style={styles.requeueAllBtnText}>
                {approvingPlaylist ? 'Envoi…' : `Relancer (${pendingValidationVideos.length})`}
              </Text>
            </TvFocusable>
          ) : null}
        </View>
        <View style={styles.searchRow}>
          <TvTextInput
            style={styles.searchInput}
            value={playlistFilterQ}
            onChangeText={setPlaylistFilterQ}
            placeholder="Filtrer dans cette playlist..."
            placeholderTextColor="#9ca3af"
            returnKeyType="search"
            focusColor={TV_THEME.brandBlue}
            onSubmitEditing={() => setAppliedFilterQ(playlistFilterQ)}
          />
          <TvFocusable style={styles.searchOkBtn} focusColor={TV_THEME.gold} onPress={() => setAppliedFilterQ(playlistFilterQ)}>
            <Text style={styles.searchOkText}>Filtrer</Text>
          </TvFocusable>
        </View>
      </View>
    </View>
  )

  const listFooter = (
    <View style={styles.footerSections}>
      {loadingMore ? (
        <View style={styles.footerLoader}>
          <ActivityIndicator size="small" color="#4f46e5" />
          <Text style={styles.footerLoaderText}>Chargement de la suite…</Text>
        </View>
      ) : currentPage < totalPages ? (
        <TvFocusable style={styles.loadMoreBtn} focusColor={TV_THEME.brandBlue} onPress={handleLoadMore}>
          <Text style={styles.loadMoreText}>Charger plus de vidéos ({videos.length}/{totalVideos})</Text>
        </TvFocusable>
      ) : null}

      {/* Import externe dans une playlist existante */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Importer depuis une URL externe</Text>
        <Text style={styles.helperTextTop}>
          YouTube, Vimeo ou Dailymotion — import asynchrone par lots avec détection des doublons.
        </Text>
        <TvTextInput
          style={styles.input}
          value={editImportUrl}
          onChangeText={setEditImportUrl}
          placeholder="https://www.youtube.com/playlist?list=..."
          placeholderTextColor="#9ca3af"
          autoCapitalize="none"
          autoCorrect={false}
          focusColor={TV_THEME.brandBlue}
        />
        <TvFocusable
          style={[styles.secondaryBtn, (startingEditImport || !editImportUrl.trim()) && styles.disabledBtn]}
          focusColor={TV_THEME.gold}
          onPress={() => { void handleStartEditImport() }}
          disabled={startingEditImport || !editImportUrl.trim()}
        >
          <Text style={styles.secondaryBtnText}>
            {startingEditImport ? 'Démarrage…' : 'Lancer l’import en arrière-plan'}
          </Text>
        </TvFocusable>
      </View>

      {/* Ajouter des vidéos */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Ajouter des vidéos</Text>
        <View style={styles.searchRow}>
          <TvTextInput
            style={styles.searchInput}
            value={searchQ}
            onChangeText={setSearchQ}
            placeholder="Rechercher une vidéo..."
            placeholderTextColor="#9ca3af"
            returnKeyType="search"
            focusColor={TV_THEME.brandBlue}
            onSubmitEditing={() => { void handleSearchVideos() }}
          />
          <TvTextInput
            style={styles.searchLangInput}
            value={searchLang}
            onChangeText={setSearchLang}
            placeholder="Langue"
            placeholderTextColor="#9ca3af"
            autoCapitalize="none"
            focusColor={TV_THEME.brandBlue}
          />
          <TvFocusable
            style={[styles.searchOkBtn, searching && styles.disabledBtn]}
            focusColor={TV_THEME.gold}
            onPress={() => { void handleSearchVideos() }}
            disabled={searching}
          >
            <Text style={styles.searchOkText}>{searching ? '…' : 'OK'}</Text>
          </TvFocusable>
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
                  <TvFocusable
                    style={[
                      styles.addSearchBtn,
                      alreadyAdded && styles.addSearchBtnAdded,
                      addingVideoId === v.id && styles.disabledBtn,
                    ]}
                    focusColor={TV_THEME.gold}
                    onPress={() => { if (!alreadyAdded) void handleAddVideo(v.id) }}
                    disabled={alreadyAdded || addingVideoId === v.id}
                  >
                    <Text style={[styles.addSearchBtnText, alreadyAdded && styles.addSearchBtnTextAdded]}>
                      {alreadyAdded ? '✓ Ajoutée' : addingVideoId === v.id ? '…' : '+ Ajouter'}
                    </Text>
                  </TvFocusable>
                </View>
              )
            })}
          </View>
        )}
      </View>

      {/* Publication programmée */}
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
            <TvFocusable style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }} focusColor="#dc2626" onPress={() => { void handleClearSchedule() }} disabled={scheduling}>
              <Text style={styles.clearScheduleText}>Annuler</Text>
            </TvFocusable>
          </View>
        ) : scheduleResult !== undefined && scheduleResult !== null ? (
          <View style={styles.scheduleStatusRow}>
            <Text style={styles.scheduleStatusSuccess}>
              ✓ Programmée pour le {formatScheduleInputValue(scheduleResult)}
            </Text>
            <TvFocusable style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }} focusColor="#dc2626" onPress={() => { void handleClearSchedule() }} disabled={scheduling}>
              <Text style={styles.clearScheduleText}>Annuler</Text>
            </TvFocusable>
          </View>
        ) : scheduleResult === null ? (
          <Text style={styles.helperTextTop}>Aucune publication programmée.</Text>
        ) : null}

        <Text style={styles.label}>Date et heure (AAAA-MM-JJ HH:MM)</Text>
        <TvTextInput
          style={styles.input}
          value={scheduleValue}
          onChangeText={setScheduleValue}
          placeholder="2026-12-31 18:00"
          placeholderTextColor="#9ca3af"
          autoCapitalize="none"
          focusColor={TV_THEME.brandBlue}
        />
        <View style={styles.presetRow}>
          <TvFocusable style={styles.presetChip} focusColor={TV_THEME.brandBlue} onPress={() => setScheduleValue(getNextHourInput())}>
            <Text style={styles.presetChipText}>Dans 1h</Text>
          </TvFocusable>
          <TvFocusable style={styles.presetChip} focusColor={TV_THEME.brandBlue} onPress={() => setScheduleValue(getTomorrowEveningInput())}>
            <Text style={styles.presetChipText}>Demain 18h</Text>
          </TvFocusable>
        </View>
        <TvFocusable
          style={[styles.secondaryBtn, (scheduling || !scheduleValue.trim()) && styles.disabledBtn]}
          focusColor={TV_THEME.gold}
          onPress={() => { void handleSchedule() }}
          disabled={scheduling || !scheduleValue.trim()}
        >
          <Text style={styles.secondaryBtnText}>{scheduling ? '…' : 'Programmer'}</Text>
        </TvFocusable>
        {scheduleError ? <Text style={styles.inlineErrText}>{scheduleError}</Text> : null}
      </View>

      {/* Partage */}
      {visibility !== 'PRIVATE' ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Partage</Text>

          {visibility === 'SHARED_USERS' ? (
            <View>
              <Text style={styles.helperTextTop}>Inviter un utilisateur par email</Text>
              <TvTextInput
                style={styles.input}
                value={shareEmail}
                onChangeText={setShareEmail}
                placeholder="email@exemple.com"
                placeholderTextColor="#9ca3af"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                focusColor={TV_THEME.brandBlue}
              />
              <View style={styles.chipRow}>
                <TvFocusable
                  focusColor={TV_THEME.brandBlue}
                  style={[styles.chip, shareRole === 'VIEWER' && styles.chipActive]}
                  onPress={() => setShareRole('VIEWER')}
                >
                  <Text style={[styles.chipText, shareRole === 'VIEWER' && styles.chipTextActive]}>Lecteur</Text>
                </TvFocusable>
                <TvFocusable
                  focusColor={TV_THEME.brandBlue}
                  style={[styles.chip, shareRole === 'EDITOR' && styles.chipActive]}
                  onPress={() => setShareRole('EDITOR')}
                >
                  <Text style={[styles.chipText, shareRole === 'EDITOR' && styles.chipTextActive]}>Éditeur</Text>
                </TvFocusable>
              </View>
              <TvFocusable
                style={[styles.secondaryBtn, (sharing || !shareEmail.trim()) && styles.disabledBtn]}
                focusColor={TV_THEME.gold}
                onPress={() => { void handleShareUser() }}
                disabled={sharing || !shareEmail.trim()}
              >
                <Text style={styles.secondaryBtnText}>{sharing ? '…' : 'Inviter'}</Text>
              </TvFocusable>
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
                  <TvTextInput
                    style={[styles.input, styles.monoInput]}
                    value={shareLink}
                    editable={false}
                    selectTextOnFocus
                  />
                  <TvFocusable style={styles.secondaryBtn} focusColor={TV_THEME.gold} onPress={() => { void handleShareNativeLink() }}>
                    <Text style={styles.secondaryBtnText}>Partager le lien</Text>
                  </TvFocusable>
                </View>
              ) : (
                <TvFocusable
                  style={[styles.secondaryBtn, generatingLink && styles.disabledBtn]}
                  focusColor={TV_THEME.gold}
                  onPress={() => { void handleGenerateLink() }}
                  disabled={generatingLink}
                >
                  <Text style={styles.secondaryBtnText}>{generatingLink ? '…' : 'Générer un lien'}</Text>
                </TvFocusable>
              )}
              {shareError ? <Text style={styles.inlineErrText}>{shareError}</Text> : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Zone de danger */}
      <View style={styles.dangerCard}>
        <Text style={styles.dangerTitle}>⚠️ Zone de danger</Text>
        <Text style={styles.dangerDesc}>
          Supprimer cette playlist la retirera définitivement de votre compte et du mode enfant.
        </Text>
        <TvFocusable
          style={[styles.deleteBtn, deleting && styles.disabledBtn]}
          focusColor={TV_THEME.danger}
          onPress={confirmDelete}
          disabled={deleting}
          activeOpacity={0.85}
        >
          {deleting
            ? <ActivityIndicator color="#ffffff" />
            : <Text style={styles.deleteBtnText}>🗑️ Supprimer définitivement cette playlist</Text>}
        </TvFocusable>
      </View>
    </View>
  )

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kav}>
        <FlatList
          data={videos}
          keyExtractor={pv => pv.video?.id ?? pv.id}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          ListFooterComponent={listFooter}
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Text style={styles.emptySectionText}>
                {appliedFilterQ
                  ? 'Aucune vidéo ne correspond à ce filtre.'
                  : 'Aucune vidéo — recherchez ci-dessous pour en ajouter.'}
              </Text>
            </View>
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={false}
          renderItem={({ item: pv, index }) => (
            <View style={styles.videoRowContainer}>
              <PlaylistVideoRow
                pv={pv}
                index={index}
                totalCount={videos.length}
                isEditingTitle={editingVideoId === pv.video.id}
                editedTitle={editedVideoTitle}
                removing={removingVideoId === pv.video.id}
                approving={approvingVideoId === pv.video.id}
                approvingAny={Boolean(approvingVideoId) || approvingPlaylist}
                onChangeEditedTitle={setEditedVideoTitle}
                onStartEditTitle={(vid, t) => {
                  setEditingVideoId(vid)
                  setEditedVideoTitle(t)
                }}
                onCancelEditTitle={() => setEditingVideoId(null)}
                onSaveTitle={vid => { void handleSaveVideoTitle(vid) }}
                onApproveVideo={vid => { void handleApproveVideo(vid) }}
                onMoveVideo={(vid, dir) => { void moveVideo(vid, dir) }}
                onRemoveVideo={vid => { void handleRemoveVideo(vid) }}
              />
            </View>
          )}
        />
      </KeyboardAvoidingView>

      <Modal visible={showCategoryModal} transparent animationType="slide" onRequestClose={() => setShowCategoryModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowCategoryModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>Catégorie thématique</Text>
          <ScrollView style={styles.modalList}>
            {PLAYLIST_CATEGORIES.map(cat => {
              const active = category === cat.id
              return (
                <TvFocusable
                  key={cat.id}
                  focusColor={TV_THEME.brandBlue}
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
                </TvFocusable>
              )
            })}
          </ScrollView>
          <TvFocusable style={styles.modalCloseBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowCategoryModal(false)}>
            <Text style={styles.modalCloseBtnText}>Fermer</Text>
          </TvFocusable>
        </View>
      </Modal>

      <Modal visible={showLanguageModal} transparent animationType="slide" onRequestClose={() => setShowLanguageModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowLanguageModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>Langue principale</Text>
          <ScrollView style={styles.modalList}>
            {LANGUAGE_OPTIONS.map(opt => {
              const active = language === opt.value
              return (
                <TvFocusable
                  key={opt.value}
                  focusColor={TV_THEME.brandBlue}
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
                </TvFocusable>
              )
            })}
          </ScrollView>
          <TvFocusable style={styles.modalCloseBtn} focusColor={TV_THEME.brandBlue} onPress={() => setShowLanguageModal(false)}>
            <Text style={styles.modalCloseBtnText}>Fermer</Text>
          </TvFocusable>
        </View>
      </Modal>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  kav: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc' },
  scroll: { padding: 16, paddingBottom: 36 },
  headerSections: { gap: 14, marginBottom: 4 },
  footerSections: { gap: 14, marginTop: 14 },
  pageHeader: { gap: 4, marginBottom: 12 },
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
  cardHeaderOnly: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: '#e2e8f0',
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: '#e2e8f0',
  },
  videoRowContainer: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#e2e8f0',
  },
  collapseHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  collapseChevron: { fontSize: 12, color: '#64748b', fontWeight: '700' },
  collapseBody: { marginTop: 14 },
  importProgressCard: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  importProgressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  importProgressTitle: { fontSize: 14, fontWeight: '800', color: '#312e81' },
  importPercentText: { fontSize: 14, fontWeight: '800', color: '#4338ca' },
  progressTrack: {
    height: 8,
    backgroundColor: '#e0e7ff',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#4f46e5',
    borderRadius: 4,
  },
  importStatsText: { fontSize: 12, color: '#3730a3', fontWeight: '600' },
  importActionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  importCtrlBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  importCtrlBtnText: { fontSize: 12, fontWeight: '700', color: '#3730a3' },
  importCtrlBtnPrimary: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#4f46e5',
  },
  importCtrlBtnPrimaryText: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
  importCtrlBtnDanger: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  importCtrlBtnDangerText: { fontSize: 12, fontWeight: '700', color: '#dc2626' },
  importErrorsBox: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
    gap: 4,
  },
  importErrorRow: { fontSize: 11, color: '#b91c1c' },
  footerLoader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12 },
  footerLoaderText: { fontSize: 12, color: '#64748b' },
  loadMoreBtn: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  loadMoreText: { fontSize: 13, fontWeight: '700', color: '#4338ca' },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 14 },
  sectionTitleNoMargin: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155', marginBottom: 6 },
  labelNoMargin: { fontSize: 13, fontWeight: '600', color: '#334155' },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8 },
  labelHintRight: { fontSize: 11, fontWeight: '600', color: '#4f46e5' },
  optionalTag: { fontWeight: '400', color: '#94a3b8' },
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
  categoryCardActive: { borderColor: '#4f46e5', backgroundColor: '#eef2ff' },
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
  visibilityCardActive: { borderColor: '#4f46e5', backgroundColor: '#eef2ff' },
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
  importCheckBoxCardActive: { borderColor: '#4f46e5', backgroundColor: '#eef2ff' },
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
  videoPos: { width: 28, textAlign: 'center', fontSize: 11, fontWeight: '700', color: '#64748b' },
  videoThumb: { width: 52, height: 36, borderRadius: 6, backgroundColor: '#e2e8f0' },
  videoThumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  videoThumbEmoji: { fontSize: 14 },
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
    gap: 10,
  },
  dangerTitle: { fontSize: 14, fontWeight: '800', color: '#991b1b' },
  dangerDesc: { fontSize: 12, color: '#b91c1c', lineHeight: 17 },
  deleteBtn: {
    height: 44,
    backgroundColor: '#dc2626',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 12, padding: 12 },
  errorText: { color: '#b91c1c', fontSize: 13 },
  disabledBtn: { opacity: 0.55 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)' },
  modalSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '65%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
    alignSelf: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 12 },
  modalList: { marginBottom: 12 },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  modalOptionActive: { backgroundColor: '#eef2ff' },
  modalOptionText: { fontSize: 14, fontWeight: '600', color: '#334155' },
  modalOptionTextActive: { color: '#312e81', fontWeight: '700' },
  modalCheck: { fontSize: 15, fontWeight: '800', color: '#4f46e5' },
  modalCloseBtn: { backgroundColor: '#f1f5f9', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  modalCloseBtnText: { fontSize: 14, fontWeight: '600', color: '#334155' },
})
