'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useAuth } from '../../../../hooks/useAuth'
import { useChildSession } from '../../../../hooks/useChildSession'
import { api, VideoFavorite } from '../../../../lib/api'
import { RemoteImage } from '../../../../components/RemoteImage'
import { LoadError } from '../../../../components/LoadError'
import { useTvNavigation } from '../../../../hooks/useTvNavigation'
import { Clapperboard, Heart, Play } from 'lucide-react'

function formatDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m}m${s > 0 ? ` ${s}s` : ''}` : `${sec}s`
}

export default function ChildFavoritesPage() {
  const locale = useLocale()
  const router = useRouter()
  const { token } = useAuth()
  const { session } = useChildSession()
  const { isTv } = useTvNavigation({ enabled: false })
  const [favorites, setFavorites] = useState<VideoFavorite[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [removing, setRemoving] = useState<string | null>(null)

  useEffect(() => {
    if (!token || !session?.profileId) return
    setLoadFailed(false)
    api.favorites.list(token, session.profileId)
      .then(setFavorites)
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false))
  }, [token, session?.profileId, reloadKey])

  const handleRemove = async (videoId: string) => {
    if (!token || !session?.profileId || removing) return
    setRemoving(videoId)
    setFavorites(prev => prev.filter(f => f.videoId !== videoId))
    try {
      await api.favorites.remove(token, session.profileId, videoId)
    } catch {
      api.favorites.list(token, session.profileId).then(setFavorites).catch(() => {})
    } finally {
      setRemoving(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-[#1c90d8] border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <div className={`space-y-6 ${isTv ? 'bg-[#090d16] text-slate-50' : 'bg-white text-black'}`}>
      <h1 className={`text-2xl sm:text-3xl font-black ${isTv ? 'text-white' : 'text-black'}`}>Mes favoris</h1>

      {loadFailed ? (
        <LoadError dark={isTv} onRetry={() => { setLoading(true); setReloadKey((k) => k + 1) }} />
      ) : favorites.length === 0 ? (
        <div className={`text-center py-16 rounded-3xl border max-w-md mx-auto shadow-sm ${isTv ? 'bg-[#162033] border-white/10' : 'bg-white/80 border-black/10'}`}>
          <Heart className="mx-auto mb-4 h-12 w-12 text-rose-400" strokeWidth={1.5} aria-hidden="true" />
          <p className={`font-bold ${isTv ? 'text-white' : 'text-black'}`}>Aucun favori pour l&apos;instant.</p>
          <p className={`text-sm mt-1 ${isTv ? 'text-slate-400' : 'text-black/70'}`}>
            Ajoute des vidéos depuis tes playlists !
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          {favorites.map((fav, idx) => (
            <div key={fav.id} className={`group relative rounded-2xl border p-3 shadow-md transition-all ${
              isTv
                ? 'bg-[#162033] border-white/10 hover:border-sky-400'
                : 'bg-white/80 border-black/10 hover:border-[#1c90d8]'
            }`}>
              <button
                onClick={() => router.push(`/${locale}/child/watch/${fav.videoId}`)}
                data-tv-focus={idx === 0 ? 'primary' : undefined}
                className="w-full text-left"
              >
                <div className="relative bg-slate-100 rounded-xl overflow-hidden" style={{ paddingBottom: '56.25%' }}>
                  {fav.video.thumbnailUrl ? (
                    <RemoteImage
                      src={fav.video.thumbnailUrl}
                      alt={fav.video.title}
                      fill
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Clapperboard className="h-8 w-8 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                    </div>
                  )}
                  {fav.video.durationSec && (
                    <span className="absolute bottom-2 right-2 bg-black/80 text-white text-xs px-2 py-0.5 rounded font-bold">
                      {formatDuration(fav.video.durationSec)}
                    </span>
                  )}
                  <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center shadow-md">
                      <Play className="ml-0.5 h-4 w-4 fill-black text-black" aria-hidden="true" />
                    </div>
                  </div>
                </div>
                <p className={`text-sm font-bold line-clamp-2 mt-2 leading-snug px-0.5 transition-colors ${isTv ? 'text-white group-hover:text-sky-400' : 'text-black group-hover:text-[#1c90d8]'}`}>
                  {fav.video.title}
                </p>
              </button>

              <button
                onClick={() => handleRemove(fav.videoId)}
                disabled={removing === fav.videoId}
                title="Retirer des favoris"
                className={`mt-2 text-xs font-bold hover:text-red-400 py-1 px-2.5 rounded-lg transition-colors ${
                  isTv ? 'text-slate-300 bg-white/10 hover:bg-white/20' : 'text-black/60 bg-black/5 hover:bg-black/10'
                }`}
              >
                {removing === fav.videoId ? 'Suppression…' : (<span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> Retirer</span>)}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
