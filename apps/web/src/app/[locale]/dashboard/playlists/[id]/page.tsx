'use client'

import { useEffect, useState, useRef } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useAuth } from '../../../../../hooks/useAuth'
import { api, PlaylistDetail } from '../../../../../lib/api'
import { RemoteImage } from '../../../../../components/RemoteImage'

const TvCastRemoteModal = dynamic(
  () => import('../../../../../components/TvCastRemoteModal').then(m => m.TvCastRemoteModal),
  { ssr: false },
)
import {
  unpackPlaylistDescription,
  getCategoryBadge,
  getLanguageBadge,
} from '../../../../../lib/playlistCategory'

const VIDEOS_PER_PAGE = 12

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function formatDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m}m${s > 0 ? ` ${s}s` : ''}` : `${s}s`
}

export default function ParentPlaylistPage() {
  const { id } = useParams<{ id: string }>()
  const locale = useLocale()
  const router = useRouter()
  const { token, loading: authLoading } = useAuth()
  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [castOpen, setCastOpen] = useState(false)
  const [castVideo, setCastVideo] = useState<{ id: string; title: string } | null>(null)
  const [visibleCount, setVisibleCount] = useState(VIDEOS_PER_PAGE)
  const [loadingMore, setLoadingMore] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const handleDelete = async () => {
    if (!token || !playlist) return
    if (!window.confirm(`Supprimer définitivement la playlist « ${playlist.name} » ? Cette action est irréversible.`)) return
    setDeleting(true)
    setError('')
    try {
      await api.playlists.delete(token, id)
      router.push(`/${locale}/dashboard/playlists`)
    } catch {
      setError('Impossible de supprimer cette playlist.')
      setDeleting(false)
    }
  }

  const handleExport = async () => {
    if (!token || !playlist) return
    setExporting(true)
    try {
      const blob = await api.playlists.exportCsv(token, id)
      const safe = playlist.name.replace(/[^a-z0-9_\-]/gi, '_').toLowerCase()
      downloadBlob(blob, `playlist-${safe}.csv`)
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    if (!token) return
    api.playlists.getById(token, id)
      .then(setPlaylist)
      .catch(() => setError('Impossible de charger la playlist'))
      .finally(() => setLoading(false))
  }, [token, id])

  const videos = playlist ? [...playlist.playlistVideos].sort((a, b) => a.position - b.position) : []
  const hasMore = visibleCount < videos.length
  const visibleVideos = videos.slice(0, visibleCount)

  // Infinite scroll observer
  useEffect(() => {
    if (!sentinelRef.current || !hasMore) return
    const observer = new IntersectionObserver(
      entries => {
        if (entries[0].isIntersecting && hasMore) {
          setLoadingMore(true)
          setTimeout(() => {
            setVisibleCount(prev => Math.min(prev + VIDEOS_PER_PAGE, videos.length))
            setLoadingMore(false)
          }, 150)
        }
      },
      { rootMargin: '250px' }
    )
    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [hasMore, videos.length])

  if (authLoading || loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-[#1c90d8] border-t-transparent rounded-full" />
      </div>
    )
  }

  if (error || !playlist) {
    return (
      <div className="text-center py-16">
        <p className="text-gray-500">{error || 'Playlist introuvable'}</p>
        <button onClick={() => router.back()} className="mt-4 text-primary-600 hover:underline text-sm font-medium">← Retour</button>
      </div>
    )
  }

  const { category, cleanDescription } = playlist
    ? unpackPlaylistDescription(playlist.description, playlist.name)
    : { category: 'general', cleanDescription: '' }
  const categoryBadge = getCategoryBadge(category)
  const primaryLang = playlist?.languages?.[0] ? getLanguageBadge(playlist.languages[0]) : null

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <button onClick={() => router.back()} className="mt-1 text-gray-400 hover:text-gray-600 transition-colors">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-gray-900 truncate">{playlist.name}</h1>
            <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
              <span>{categoryBadge.emoji}</span>
              <span>{categoryBadge.label}</span>
            </span>
            {primaryLang && (
              <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">
                <span>{primaryLang.flag}</span>
                <span>{primaryLang.label}</span>
              </span>
            )}
          </div>
          {cleanDescription && (
            <p className="text-gray-500 text-sm mt-1">{cleanDescription}</p>
          )}
          <div className="flex items-center gap-3 mt-2">
            <span className="text-xs text-gray-400">{videos.length} vidéo{videos.length !== 1 ? 's' : ''}</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 capitalize">
              {playlist.visibility.toLowerCase().replace('_', ' ')}
            </span>
          </div>
        </div>
        <div className="flex flex-shrink-0 flex-wrap items-center justify-end gap-2">
          <Link
            href={`/${locale}/dashboard/playlists/${id}/edit`}
            className="rounded-xl bg-primary-600 px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[#1572ab] shadow-sm flex items-center gap-1.5"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Modifier la playlist
          </Link>
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="text-sm text-red-600 font-medium border border-red-200 bg-red-50/50 rounded-xl px-3.5 py-1.5 hover:bg-red-100 transition-colors disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
            title="Supprimer cette playlist"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
            {deleting ? 'Suppression…' : 'Supprimer'}
          </button>
          <button
            onClick={handleExport}
            disabled={exporting || videos.length === 0}
            className="text-sm text-gray-600 font-medium border border-gray-200 rounded-xl px-3.5 py-1.5 hover:bg-gray-50 transition-colors disabled:opacity-40 flex items-center gap-1.5 shadow-sm"
            title="Exporter en CSV"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            {exporting ? 'Export…' : 'CSV'}
          </button>
          <button
            type="button"
            onClick={() => {
              const first = videos[0]?.video
              setCastVideo(first ? { id: first.id, title: first.title } : null)
              setCastOpen(true)
            }}
            className="text-sm text-indigo-700 font-medium border border-indigo-200 bg-indigo-50 rounded-xl px-3.5 py-1.5 hover:bg-indigo-100 transition-colors shadow-sm"
          >
            📺 Diffuser sur TV
          </button>
          <Link
            href={`/${locale}/child`}
            className="text-sm text-primary-600 font-medium border border-sky-200 bg-sky-50 rounded-xl px-3.5 py-1.5 hover:bg-sky-100 transition-colors shadow-sm"
          >
            Mode enfant
          </Link>
        </div>
      </div>

      {/* Video grid */}
      {videos.length === 0 ? (
        <div className="border-2 border-dashed border-gray-200 rounded-xl p-12 text-center">
          <svg className="w-10 h-10 text-gray-300 mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.069A1 1 0 0121 8.87v6.26a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
          </svg>
          <p className="text-gray-400 text-sm">Aucune vidéo approuvée dans cette playlist</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleVideos.map(({ video, position }) => (
            <Link
              key={video.id}
              href={`/${locale}/child/watch/${video.id}?playlist=${id}`}
              className="group bg-white rounded-2xl border border-gray-200 overflow-hidden hover:border-sky-300 hover:shadow-lg transition-all active:scale-[0.99]"
            >
              {/* Thumbnail */}
              <div className="relative w-full bg-gray-100" style={{ paddingBottom: '56.25%' }}>
                {video.thumbnailUrl ? (
                  <RemoteImage
                    src={video.thumbnailUrl}
                    alt={video.title}
                    fill
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <svg className="w-10 h-10 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                )}
                {/* Play overlay */}
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/20">
                  <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-lg">
                    <svg className="w-5 h-5 text-primary-600 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </div>
                </div>
                {video.durationSec && (
                  <span className="absolute bottom-2 right-2 bg-black/70 text-white text-xs px-1.5 py-0.5 rounded font-medium">
                    {formatDuration(video.durationSec)}
                  </span>
                )}
              </div>

              {/* Info */}
              <div className="p-3">
                <p className="text-sm font-semibold text-gray-900 line-clamp-2 leading-snug group-hover:text-primary-600 transition-colors">{video.title}</p>
                {video.embedStatus === 'UNAVAILABLE' && (
                  <p
                    className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200"
                    title="Le propriétaire de la vidéo a désactivé la lecture sur d'autres sites, ou la vidéo a été retirée. Elle est masquée pour vos enfants."
                  >
                    <span aria-hidden="true">⚠</span> Indisponible pour vos enfants
                  </p>
                )}
                <div className="flex items-center gap-2 mt-1.5">
                  <span className="text-xs font-medium text-gray-400">#{position}</span>
                  {video.language && (
                    <span className="text-xs text-gray-400 uppercase font-medium">{video.language}</span>
                  )}
                  <span className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-700 font-medium ml-auto">
                    {video.ageRating.replace('_', '+')}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Infinite scroll sentinel & status */}
      <div ref={sentinelRef} className="py-6 flex flex-col items-center justify-center gap-2">
        {loadingMore && (
          <div className="flex items-center gap-2 text-sm text-primary-600 font-medium">
            <div className="animate-spin h-5 w-5 border-2 border-[#1c90d8] border-t-transparent rounded-full" />
            <span>Chargement des vidéos…</span>
          </div>
        )}
        {!hasMore && videos.length > VIDEOS_PER_PAGE && (
          <span className="text-xs text-gray-400 font-medium">
            Toutes les {videos.length} vidéos sont affichées
          </span>
        )}
      </div>

      {token && (
        <TvCastRemoteModal
          token={token}
          open={castOpen}
          videoId={castVideo?.id}
          videoTitle={castVideo?.title}
          onClose={() => setCastOpen(false)}
        />
      )}
    </div>
  )
}
