import React, { useContext, useState } from 'react'
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  TextInput, ActivityIndicator, Modal, ScrollView,
} from 'react-native'
import { AuthContext } from '../../hooks/useAuth'
import { api, VideoSearchResult, VideoSubmission } from '../../api'
import { PlaylistPickerModal } from '../../components/PlaylistPickerModal'
import { ProfilePickerModal } from '../../components/ProfilePickerModal'
import { TvFocusable } from '../../components/TvFocusable'
import { TV_THEME } from '../../utils/tv'
import { getAuthErrorMessage } from '../../utils/authError'

type ActionTarget = { id: string; title: string } | null

const AGE_COLORS: Record<string, string> = {
  ALL: '#d1fae5', G: '#d1fae5', PG: '#fef3c7', PG13: '#fed7aa', R: '#fecaca',
}

const AGE_FILTER_OPTIONS = [
  { value: '', label: 'Tous âges' },
  { value: 'ALL', label: 'Tous publics' },
  { value: 'AGE_4_PLUS', label: '4+' },
  { value: 'AGE_7_PLUS', label: '7+' },
  { value: 'AGE_10_PLUS', label: '10+' },
]

const LANG_FILTER_OPTIONS = [
  { value: '', label: 'Toutes langues' },
  { value: 'fr', label: 'FR' },
  { value: 'en', label: 'EN' },
  { value: 'ar', label: 'AR' },
]

const VIDEO_URL_RE = /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch|shorts|live|embed)|youtu\.be|vimeo\.com|player\.vimeo\.com)\//i

function fmtDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function VideoLibraryScreen() {
  const auth = useContext(AuthContext)
  const [query, setQuery] = useState('')
  const [ageFilter, setAgeFilter] = useState('')
  const [langFilter, setLangFilter] = useState('')
  const [results, setResults] = useState<VideoSearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [actionTarget, setActionTarget] = useState<ActionTarget>(null)
  const [showActionModal, setShowActionModal] = useState(false)
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false)
  const [showProfilePicker, setShowProfilePicker] = useState(false)

  // Submit video modal
  const [showSubmitModal, setShowSubmitModal] = useState(false)
  const [submitUrl, setSubmitUrl] = useState('')
  const [submitAge, setSubmitAge] = useState('ALL')
  const [submitLang, setSubmitLang] = useState('fr')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitSuccess, setSubmitSuccess] = useState('')

  // My submissions modal
  const [showSubmissionsModal, setShowSubmissionsModal] = useState(false)
  const [submissions, setSubmissions] = useState<VideoSubmission[]>([])
  const [submissionsLoading, setSubmissionsLoading] = useState(false)

  const handleSearch = async (override?: { age?: string; lang?: string }) => {
    if (!auth?.token) return
    const nextAge = override?.age !== undefined ? override.age : ageFilter
    const nextLang = override?.lang !== undefined ? override.lang : langFilter
    setLoading(true)
    setSearched(true)
    setSearchError('')
    try {
      const res = await api.videos.search(auth.token, {
        q: query.trim() || undefined,
        ageRating: nextAge || undefined,
        language: nextLang || undefined,
        limit: 30,
      })
      setResults(res.items)
    } catch (err) {
      setResults([])
      setSearchError(getAuthErrorMessage(err, 'Impossible de rechercher les vidéos.'))
    } finally {
      setLoading(false)
    }
  }

  const handleOpenSubmissions = async () => {
    if (!auth?.token) return
    setShowSubmissionsModal(true)
    setSubmissionsLoading(true)
    try {
      setSubmissions(await api.videos.mySubmissions(auth.token))
    } catch {
      setSubmissions([])
    } finally {
      setSubmissionsLoading(false)
    }
  }

  const handleSubmitVideo = async () => {
    if (!auth?.token || submitting) return
    const cleanUrl = submitUrl.trim()
    if (!VIDEO_URL_RE.test(cleanUrl)) {
      setSubmitError('Entrez une URL HTTPS valide (YouTube ou Vimeo).')
      return
    }
    setSubmitError('')
    setSubmitSuccess('')
    setSubmitting(true)
    try {
      const created = await api.videos.submit(auth.token, {
        url: cleanUrl,
        ageRating: submitAge,
        language: submitLang || undefined,
      })
      await api.videos.approveSubmission(auth.token, created.id).catch(() => {})
      setSubmitUrl('')
      setSubmitSuccess('Vidéo ajoutée et envoyée en validation !')
    } catch (err) {
      setSubmitError(getAuthErrorMessage(err, 'Impossible d’ajouter cette vidéo.'))
    } finally {
      setSubmitting(false)
    }
  }

  const openActions = (video: VideoSearchResult) => {
    setActionTarget({ id: video.id, title: video.title })
    setShowActionModal(true)
  }

  const pickPlaylist = () => {
    setShowActionModal(false)
    setShowPlaylistPicker(true)
  }

  const pickProfile = () => {
    setShowActionModal(false)
    setShowProfilePicker(true)
  }

  return (
    <View style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.title}>Vidéothèque</Text>
        <View style={styles.headerActions}>
          <TvFocusable
            style={styles.subBtn}
            focusColor={TV_THEME.focusAccent}
            onPress={() => { void handleOpenSubmissions() }}
            activeOpacity={0.8}
          >
            <Text style={styles.subBtnText}>Mes ajouts</Text>
          </TvFocusable>
          <TvFocusable
            style={styles.addHeaderBtn}
            focusColor={TV_THEME.gold}
            onPress={() => { setSubmitError(''); setSubmitSuccess(''); setShowSubmitModal(true) }}
            activeOpacity={0.85}
          >
            <Text style={styles.addHeaderBtnText}>+ Ajouter</Text>
          </TvFocusable>
        </View>
      </View>

      <View style={styles.searchRow}>
        <TextInput
          style={styles.input}
          placeholder="Rechercher une vidéo..."
          placeholderTextColor="#9ca3af"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => { void handleSearch() }}
          returnKeyType="search"
          autoCorrect={false}
        />
        <TvFocusable style={styles.searchBtn} focusColor={TV_THEME.gold} onPress={() => { void handleSearch() }} activeOpacity={0.8}>
          <Text style={styles.searchBtnText}>Chercher</Text>
        </TvFocusable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtersBar} contentContainerStyle={styles.filtersContent}>
        {AGE_FILTER_OPTIONS.map(opt => {
          const active = ageFilter === opt.value
          return (
            <TouchableOpacity
              key={`age-${opt.value || 'all'}`}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => {
                setAgeFilter(opt.value)
                if (searched) void handleSearch({ age: opt.value })
              }}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{opt.label}</Text>
            </TouchableOpacity>
          )
        })}
        {LANG_FILTER_OPTIONS.map(opt => {
          const active = langFilter === opt.value
          return (
            <TouchableOpacity
              key={`lang-${opt.value || 'all'}`}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => {
                setLangFilter(opt.value)
                if (searched) void handleSearch({ lang: opt.value })
              }}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{opt.label}</Text>
            </TouchableOpacity>
          )
        })}
      </ScrollView>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 48 }} size="large" color="#1c90d8" />
      ) : searchError ? (
        <View style={styles.placeholder}>
          <Text style={styles.errorText}>{searchError}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => { void handleSearch() }}>
            <Text style={styles.retryBtnText}>Réessayer</Text>
          </TouchableOpacity>
        </View>
      ) : !searched ? (
        <View style={styles.placeholder}>
          <Text style={styles.placeholderText}>Saisissez un terme et lancez la recherche.</Text>
          <TvFocusable style={styles.browseBtn} focusColor={TV_THEME.focusAccent} onPress={() => { void handleSearch() }} activeOpacity={0.85}>
            <Text style={styles.browseBtnText}>Parcourir tout le catalogue</Text>
          </TvFocusable>
        </View>
      ) : results.length === 0 ? (
        <View style={styles.placeholder}>
          <Text style={styles.placeholderText}>Aucun résultat.</Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={v => v.id}
          contentContainerStyle={styles.list}
          renderItem={({ item: v }) => (
            <View style={styles.card}>
              <View style={styles.thumb}>
                <Text style={styles.thumbIcon}>🎬</Text>
              </View>
              <View style={styles.info}>
                <Text style={styles.videoTitle} numberOfLines={2}>{v.title}</Text>
                <View style={styles.tags}>
                  <View style={[styles.tag, { backgroundColor: AGE_COLORS[v.ageRating] ?? '#f3f4f6' }]}>
                    <Text style={styles.tagText}>{v.ageRating}</Text>
                  </View>
                  {v.durationSec ? (
                    <Text style={styles.duration}>{fmtDuration(v.durationSec)}</Text>
                  ) : null}
                  {v.language ? (
                    <Text style={styles.lang}>{v.language.toUpperCase()}</Text>
                  ) : null}
                </View>
              </View>
              <TvFocusable
                style={styles.addBtn}
                focusColor={TV_THEME.gold}
                onPress={() => openActions(v)}
                activeOpacity={0.7}
              >
                <Text style={styles.addBtnText}>+</Text>
              </TvFocusable>
            </View>
          )}
        />
      )}

      {/* Action modal */}
      <Modal visible={showActionModal} transparent animationType="fade" onRequestClose={() => setShowActionModal(false)}>
        <TouchableOpacity style={styles.actionBackdrop} activeOpacity={1} onPress={() => setShowActionModal(false)} />
        <View style={styles.actionSheet}>
          <View style={styles.handle} />
          <Text style={styles.actionTitle} numberOfLines={1}>{actionTarget?.title}</Text>
          <TouchableOpacity style={styles.actionItem} onPress={pickPlaylist} activeOpacity={0.7}>
            <Text style={styles.actionIcon}>📋</Text>
            <Text style={styles.actionLabel}>Ajouter à une playlist</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionItem} onPress={pickProfile} activeOpacity={0.7}>
            <Text style={styles.actionIcon}>♥</Text>
            <Text style={styles.actionLabel}>Ajouter aux favoris d&apos;un profil</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionCancel} onPress={() => setShowActionModal(false)} activeOpacity={0.7}>
            <Text style={styles.actionCancelText}>Annuler</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      {/* Submit video modal */}
      <Modal visible={showSubmitModal} transparent animationType="slide" onRequestClose={() => setShowSubmitModal(false)}>
        <TouchableOpacity style={styles.actionBackdrop} activeOpacity={1} onPress={() => setShowSubmitModal(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.handle} />
          <Text style={styles.modalTitle}>Ajouter une vidéo</Text>
          <Text style={styles.modalSub}>Collez un lien YouTube ou Vimeo (HTTPS).</Text>

          {submitError ? <Text style={styles.submitErr}>{submitError}</Text> : null}
          {submitSuccess ? <Text style={styles.submitOk}>{submitSuccess}</Text> : null}

          <TextInput
            style={styles.modalInput}
            value={submitUrl}
            onChangeText={setSubmitUrl}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://www.youtube.com/watch?v=..."
            placeholderTextColor="#9ca3af"
          />

          <View style={styles.modalChipRow}>
            {AGE_FILTER_OPTIONS.filter(o => o.value).map(o => (
              <TouchableOpacity
                key={o.value}
                style={[styles.filterChip, submitAge === o.value && styles.filterChipActive]}
                onPress={() => setSubmitAge(o.value)}
              >
                <Text style={[styles.filterChipText, submitAge === o.value && styles.filterChipTextActive]}>{o.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.modalChipRow}>
            {LANG_FILTER_OPTIONS.filter(o => o.value).map(o => (
              <TouchableOpacity
                key={o.value}
                style={[styles.filterChip, submitLang === o.value && styles.filterChipActive]}
                onPress={() => setSubmitLang(o.value)}
              >
                <Text style={[styles.filterChipText, submitLang === o.value && styles.filterChipTextActive]}>{o.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.modalPrimaryBtn, submitting && { opacity: 0.6 }]}
            onPress={() => { void handleSubmitVideo() }}
            disabled={submitting}
          >
            {submitting
              ? <ActivityIndicator color="#fff" />
              : <Text style={styles.modalPrimaryBtnText}>Envoyer la vidéo</Text>}
          </TouchableOpacity>
        </View>
      </Modal>

      {/* My submissions modal */}
      <Modal visible={showSubmissionsModal} transparent animationType="slide" onRequestClose={() => setShowSubmissionsModal(false)}>
        <TouchableOpacity style={styles.actionBackdrop} activeOpacity={1} onPress={() => setShowSubmissionsModal(false)} />
        <View style={[styles.modalSheet, { maxHeight: '70%' }]}>
          <View style={styles.handle} />
          <Text style={styles.modalTitle}>Mes vidéos soumises</Text>
          {submissionsLoading ? (
            <ActivityIndicator style={{ marginVertical: 24 }} color="#1c90d8" />
          ) : submissions.length === 0 ? (
            <Text style={styles.emptySubText}>Aucune vidéo soumise pour le moment.</Text>
          ) : (
            <FlatList
              data={submissions}
              keyExtractor={s => s.id}
              renderItem={({ item: s }) => (
                <View style={styles.subItem}>
                  <Text style={styles.subTitle} numberOfLines={1}>{s.title || s.sourceUrl}</Text>
                  <Text style={styles.subStatus}>Statut : {s.validationStatus}</Text>
                </View>
              )}
            />
          )}
          <TouchableOpacity style={styles.actionCancel} onPress={() => setShowSubmissionsModal(false)}>
            <Text style={styles.actionCancelText}>Fermer</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      {/* Playlist picker */}
      {actionTarget && (
        <PlaylistPickerModal
          visible={showPlaylistPicker}
          videoId={actionTarget.id}
          videoTitle={actionTarget.title}
          onClose={() => setShowPlaylistPicker(false)}
          onAdded={() => setShowPlaylistPicker(false)}
        />
      )}

      {/* Profile picker (favorites) */}
      {actionTarget && (
        <ProfilePickerModal
          visible={showProfilePicker}
          videoId={actionTarget.id}
          videoTitle={actionTarget.title}
          onClose={() => setShowProfilePicker(false)}
          onAdded={() => setShowProfilePicker(false)}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  header: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { fontSize: 22, fontWeight: '800', color: '#111827' },
  headerActions: { flexDirection: 'row', gap: 8 },
  subBtn: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  subBtnText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  addHeaderBtn: {
    borderRadius: 10,
    backgroundColor: '#1c90d8',
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  addHeaderBtnText: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
  searchRow: { flexDirection: 'row', paddingHorizontal: 16, gap: 8, marginBottom: 8 },
  input: { flex: 1, backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: '#111827', borderWidth: 1, borderColor: '#e5e7eb' },
  searchBtn: { backgroundColor: '#1c90d8', borderRadius: 12, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  searchBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  filtersBar: { maxHeight: 44, marginBottom: 6 },
  filtersContent: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  filterChipActive: { borderColor: '#1c90d8', backgroundColor: '#e0f2fe' },
  filterChipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  filterChipTextActive: { color: '#0369a1', fontWeight: '700' },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  placeholderText: { fontSize: 14, color: '#9ca3af', textAlign: 'center' },
  browseBtn: {
    marginTop: 14,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  browseBtnText: { color: '#0369a1', fontSize: 13, fontWeight: '700' },
  errorText: { fontSize: 14, color: '#b91c1c', textAlign: 'center', marginBottom: 12 },
  retryBtn: { backgroundColor: '#1c90d8', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  retryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  list: { padding: 16, gap: 10 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#f1f5f9', shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, elevation: 1 },
  thumb: { width: 52, height: 40, backgroundColor: '#f0f8fd', borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  thumbIcon: { fontSize: 20 },
  info: { flex: 1 },
  videoTitle: { fontSize: 13, fontWeight: '600', color: '#111827', lineHeight: 18 },
  tags: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  tag: { borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  tagText: { fontSize: 10, fontWeight: '700', color: '#374151' },
  duration: { fontSize: 11, color: '#9ca3af' },
  lang: { fontSize: 11, color: '#9ca3af' },
  addBtn: { width: 38, height: 38, backgroundColor: '#1c90d8', borderRadius: 19, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  addBtnText: { color: '#fff', fontSize: 22, fontWeight: '400', lineHeight: 26 },
  actionBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  actionSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 32 },
  modalSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingBottom: 28 },
  handle: { width: 40, height: 4, backgroundColor: '#e5e7eb', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 14 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 4 },
  modalSub: { fontSize: 13, color: '#64748b', marginBottom: 14 },
  modalInput: { height: 44, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 12, fontSize: 14, color: '#0f172a', marginBottom: 12 },
  modalChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  modalPrimaryBtn: { height: 46, backgroundColor: '#1c90d8', borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  modalPrimaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  submitErr: { color: '#dc2626', fontSize: 13, fontWeight: '600', marginBottom: 10 },
  submitOk: { color: '#16a34a', fontSize: 13, fontWeight: '600', marginBottom: 10 },
  emptySubText: { fontSize: 14, color: '#64748b', textAlign: 'center', paddingVertical: 24 },
  subItem: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  subTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  subStatus: { fontSize: 12, color: '#64748b', marginTop: 2 },
  actionTitle: { fontSize: 13, color: '#6b7280', paddingHorizontal: 20, marginBottom: 8 },
  actionItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14 },
  actionIcon: { fontSize: 20, marginRight: 14 },
  actionLabel: { fontSize: 15, color: '#111827', fontWeight: '500' },
  actionCancel: { marginHorizontal: 16, marginTop: 8, backgroundColor: '#f3f4f6', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  actionCancelText: { fontSize: 14, color: '#374151', fontWeight: '600' },
})
