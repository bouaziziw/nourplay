'use client'

import { useEffect, useState, useRef } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useAuth } from '../../../../../hooks/useAuth'
import { useChildSession } from '../../../../../hooks/useChildSession'
import { useOfflinePlaylists, readOfflinePlaylist } from '../../../../../hooks/useOfflinePlaylists'
import { api, PlaylistDetail } from '../../../../../lib/api'
import { RemoteImage } from '../../../../../components/RemoteImage'
import { getPlaylistTheme } from '../../../../../lib/channelTheme'
import { unpackPlaylistDescription } from '../../../../../lib/playlistCategory'
import { useTvNavigation } from '../../../../../hooks/useTvNavigation'
import { ChevronLeft, Clapperboard, CloudDownload, CloudOff, Film, Loader2, Play, Baby, CircleCheck } from 'lucide-react'

const VIDEOS_PER_PAGE = 12

function formatDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  return m > 0 ? `${m}m` : `${sec}s`
}

function offlineToPlaylistDetail(p: ReturnType<typeof readOfflinePlaylist>): PlaylistDetail | null {
  if (!p) return null
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    visibility: 'PRIVATE',
    targetAgeGroup: [],
    languages: [],
    scheduledPublishAt: null,
    createdAt: p.savedAt,
    playlistVideos: p.videos.map((v, i) => ({
      id: `${p.id}-${v.id}`,
      position: i + 1,
      video: v,
    })),
  }
}

export default function ChildPlaylistPage() {
  const { id } = useParams<{ id: string }>()
  const locale = useLocale()
  const router = useRouter()
  const { token } = useAuth()
  const { session } = useChildSession()
  const { saved, save, remove } = useOfflinePlaylists()
  const { isTv } = useTvNavigation({ enabled: false })
  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [isOfflineFallback, setIsOfflineFallback] = useState(false)
  const [visibleCount, setVisibleCount] = useState(VIDEOS_PER_PAGE)
  const [loadingMore, setLoadingMore] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const isSaved = saved.some(p => p.id === id)

  useEffect(() => {
    if (!token) return
    api.playlists.getById(token, id, session?.profileId)
      .then(p => { setPlaylist(p); setIsOfflineFallback(false) })
      .catch(() => {
        const offline = offlineToPlaylistDetail(readOfflinePlaylist(id))
        if (offline) {
          setPlaylist(offline)
          setIsOfflineFallback(true)
        } else {
          router.replace(`/${locale}/child/playlists`)
        }
      })
      .finally(() => setLoading(false))
  }, [token, id, locale, router, session?.profileId])

  const handleToggleSave = async () => {
    if (!playlist) return
    setSaving(true)
    try {
      if (isSaved) {
        await remove(id)
      } else {
        await save(playlist)
      }
    } finally {
      setSaving(false)
    }
  }

  const videos = playlist ? playlist.playlistVideos.sort((a, b) => a.position - b.position) : []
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

  if (loading) {
    return (
      <div className="flex h-96 flex-col items-center justify-center gap-4">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#1c90d8] border-t-transparent shadow-lg" />
        <p className="text-base font-bold text-sky-800 animate-pulse">
          Ouverture de la chaîne…
        </p>
      </div>
    )
  }

  if (!playlist) return null

  const theme = getPlaylistTheme(playlist.name, playlist.description)
  const { cleanDescription } = unpackPlaylistDescription(playlist.description, playlist.name)
  const firstVideo = videos[0]?.video

  return (
    <div className={`space-y-6 pb-12 ${isTv ? 'bg-[#090d16] text-slate-50' : 'bg-white'}`}>
      {/* Top Back Navigation Bar */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => router.push(`/${locale}/child/playlists`)}
          className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-extrabold border shadow-xs transition ${
            isTv
              ? 'bg-[#162033] hover:bg-[#1e293b] text-white border-white/15'
              : 'bg-white/80 hover:bg-white text-black border-black/10'
          }`}
        >
          <ChevronLeft className="h-5 w-5 text-[#1c90d8]" strokeWidth={2.5} aria-hidden="true" />
          <span>Toutes les chaînes</span>
        </button>

        <div className="flex items-center gap-2">
          {!isOfflineFallback && (
            <button
              onClick={handleToggleSave}
              disabled={saving}
              title={isSaved ? "Supprimer de l'accès hors ligne" : 'Enregistrer hors ligne'}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-extrabold transition-all shadow-xs ${
                saving
                  ? 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-500'
                  : isSaved
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-300'
                  : 'bg-white/80 text-black hover:bg-white border border-black/10'
              }`}
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin text-gray-400" aria-hidden="true" />
              ) : isSaved ? (
                <>
                  <CircleCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Enregistré hors-ligne</span>
                </>
              ) : (
                <>
                  <CloudDownload className="h-4 w-4" aria-hidden="true" />
                  <span>Enregistrer hors-ligne</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Hero Channel Showcase Banner */}
      <section
        className="relative overflow-hidden rounded-3xl p-6 sm:p-8 text-white shadow-xl"
        style={{
          background: `linear-gradient(135deg, ${theme.gradient[0]}, ${theme.gradient[1]})`,
        }}
      >
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-5">
            <div className="flex h-20 w-20 sm:h-24 sm:w-24 shrink-0 items-center justify-center rounded-3xl bg-white/20 backdrop-blur-md text-4xl sm:text-5xl shadow-inner border border-white/30">
              {theme.emoji}
            </div>
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-white/25 px-3 py-1 text-xs font-black uppercase tracking-wider backdrop-blur-sm">
                <span>{theme.illustration}</span>
                <span>{theme.channelLabel}</span>
              </div>
              <h1 className="mt-2 text-2xl sm:text-4xl font-black tracking-tight drop-shadow-sm">
                {playlist.name}
              </h1>
              {cleanDescription && (
                <p className="mt-1.5 text-sm sm:text-base font-medium text-white/90 max-w-2xl leading-relaxed">
                  {cleanDescription}
                </p>
              )}
              <div className="mt-3 flex items-center gap-3 text-xs font-bold text-white/90">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/20 px-2.5 py-1">
                  <Film className="h-3.5 w-3.5" aria-hidden="true" /> {videos.length} épisode{videos.length !== 1 ? 's' : ''}
                </span>
                {session?.displayName && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/20 px-2.5 py-1">
                    <Baby className="h-3.5 w-3.5" aria-hidden="true" /> Pour {session.displayName}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Action: Play All Button */}
          {firstVideo && (
            <div className="shrink-0">
              <Link
                href={`/${locale}/child/watch/${firstVideo.id}?playlist=${id}`}
                data-tv-focus="primary"
                className="inline-flex items-center gap-3 rounded-2xl bg-white px-6 py-4 text-base font-black text-gray-900 shadow-2xl transition hover:scale-105 active:scale-95"
                style={{ color: theme.accentColor }}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full text-white shadow-md" style={{ backgroundColor: theme.accentColor }}>
                  <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                </span>
                <span>Tout regarder</span>
              </Link>
            </div>
          )}
        </div>

        {/* Decorative background lights */}
        <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-white/15 blur-2xl pointer-events-none" />
        <div className="absolute right-1/4 -bottom-10 h-36 w-36 rounded-full bg-black/10 blur-xl pointer-events-none" />
      </section>

      {/* Offline fallback notice */}
      {isOfflineFallback && (
        <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm font-semibold text-amber-800 shadow-sm">
          <CloudOff className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Mode hors ligne actif — les vidéos nécessitent une connexion pour la lecture en streaming.</span>
        </div>
      )}

      {/* Videos Grid */}
      {videos.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-gray-200 bg-white/70 p-16 text-center shadow-sm">
          <Clapperboard className="mx-auto h-14 w-14 text-gray-300" strokeWidth={1.5} aria-hidden="true" />
          <h3 className="mt-4 text-xl font-extrabold text-gray-800">Aucune vidéo dans cette chaîne</h3>
          <p className="mt-1 text-sm font-medium text-gray-500">
            {"Reviens bientôt ou demande à ton parent d'ajouter des épisodes."}
          </p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between pt-2">
            <h2 className={`text-xl sm:text-2xl font-black ${isTv ? 'text-white' : 'text-black'}`}>
              Tous les épisodes
            </h2>
            <span className={`text-xs font-bold ${isTv ? 'text-slate-400' : 'text-black/60'}`}>
              {visibleVideos.length} sur {videos.length}
            </span>
          </div>

          <div
            aria-label="Vidéos de la chaîne"
            className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          >
            {visibleVideos.map(({ video, position }) => (
              <Link
                key={video.id}
                href={`/${locale}/child/watch/${video.id}?playlist=${id}`}
                className={`group relative flex flex-col overflow-hidden rounded-2xl shadow-md transition duration-300 border focus:outline-none focus:ring-4 focus:ring-[#1c90d8] focus:scale-[1.03] ${
                  isTv
                    ? 'bg-[#162033] border-white/10 hover:border-sky-400'
                    : 'bg-white/70 border-black/10 hover:border-[#1c90d8]'
                }`}
              >
                {/* 16:9 Thumbnail */}
                <div
                  className="relative w-full overflow-hidden bg-slate-100"
                  style={{ aspectRatio: '16/9' }}
                >
                  {video.thumbnailUrl ? (
                    <RemoteImage
                      src={video.thumbnailUrl}
                      alt={video.title}
                      fill
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-108"
                    />
                  ) : (
                    <div
                      className="flex h-full w-full items-center justify-center text-4xl"
                      style={{
                        background: `linear-gradient(135deg, ${theme.gradient[0]}, ${theme.gradient[1]})`,
                      }}
                    >
                      <span className="text-white drop-shadow">{theme.emoji}</span>
                    </div>
                  )}

                  {/* Play overlay */}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-all duration-300 group-hover:opacity-100 group-focus:opacity-100">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-black shadow-2xl transition-transform group-hover:scale-105">
                      <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                    </div>
                  </div>

                  {/* Episode Position Badge */}
                  <div className="absolute top-3 left-3 flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-xs font-black text-white">
                    <span>#{position}</span>
                  </div>

                  {/* Duration Badge */}
                  {video.durationSec && (
                    <div className="absolute bottom-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-bold text-white">
                      {formatDuration(video.durationSec)}
                    </div>
                  )}
                </div>

                {/* Video Info */}
                <div className="flex flex-1 flex-col justify-between p-4 bg-transparent">
                  <h3 className={`text-sm font-bold leading-snug line-clamp-2 transition-colors ${isTv ? 'text-white group-hover:text-sky-400' : 'text-black group-hover:text-[#1c90d8]'}`}>
                    {video.title}
                  </h3>

                  <div className={`mt-3 flex items-center justify-between border-t pt-2.5 ${isTv ? 'border-white/10' : 'border-black/10'}`}>
                    <span className="text-xs font-bold text-[#1c90d8]">
                      Regarder
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1c90d8]/10 text-[#1c90d8] text-xs font-bold group-hover:bg-[#1c90d8] group-hover:text-white transition">
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>

          {/* Infinite Scroll Sentinel */}
          <div ref={sentinelRef} className="py-8 flex flex-col items-center justify-center gap-2">
            {loadingMore && (
              <div className="flex items-center gap-2 text-sm font-bold text-[#1c90d8]">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#1c90d8] border-t-transparent" />
                <span>Chargement des vidéos suivantes…</span>
              </div>
            )}
            {!hasMore && videos.length > VIDEOS_PER_PAGE && (
              <span className="text-xs font-bold text-gray-400">
                Tous les épisodes sont affichés
              </span>
            )}
          </div>
        </>
      )}
    </div>
  )
}
