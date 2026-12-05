'use client'

import { useEffect, useState, useCallback } from 'react'
import { useAuth } from '../../../../hooks/useAuth'
import { api, ParentHistoryItem, ParentHistoryStats, ProfileSummary } from '../../../../lib/api'
import { RemoteImage } from '../../../../components/RemoteImage'

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '0m'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m${s > 0 ? ` ${s}s` : ''}`
  return `${s}s`
}

const ACTION_LABELS: Record<string, string> = {
  WATCH: 'Visionnage',
  PAUSE: 'Pause',
  PLAY: 'Lecture',
  SEARCH: 'Recherche',
  PLAYLIST_ADD: 'Ajout playlist',
  PLAYLIST_REMOVE: 'Suppression playlist',
  BLOCKED_ATTEMPT: 'Contenu bloqué',
  LOGIN: 'Connexion enfant',
}

export default function ParentHistoryPage() {
  const { token } = useAuth()
  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [items, setItems] = useState<ParentHistoryItem[]>([])
  const [activityEvents, setActivityEvents] = useState<Array<{
    id: string
    actionType: string
    deviceType?: string | null
    deviceName?: string | null
    occurredAt: string
    profile: { id: string; displayName: string }
    video?: { id: string; title: string; channelName?: string | null } | null
  }>>([])
  const [stats, setStats] = useState<ParentHistoryStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null)

  const [profileId, setProfileId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [category, setCategory] = useState('')
  const [actionType, setActionType] = useState('ALL')
  const [q, setQ] = useState('')
  const [days, setDays] = useState<7 | 30>(7)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [total, setTotal] = useState(0)

  const loadData = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try {
      const [profs, historyRes, statsRes] = await Promise.all([
        api.users.profiles(token),
        api.users.getParentHistory(token, {
          profileId: profileId || undefined,
          from: from || undefined,
          to: to || undefined,
          category: category || undefined,
          actionType: actionType !== 'ALL' ? actionType : undefined,
          q: q.trim() || undefined,
          page,
          limit: 25,
        }),
        api.users.getParentHistoryStats(token, {
          profileId: profileId || undefined,
          days,
        }),
      ])
      setProfiles(profs)
      setItems(historyRes.items)
      setActivityEvents(historyRes.activityEvents ?? [])
      setTotal(historyRes.total)
      setPages(historyRes.pages)
      setStats(statsRes)
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }, [token, profileId, from, to, category, actionType, q, page, days])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleExport = async (format: 'csv' | 'json') => {
    if (!token || exporting) return
    setExporting(format)
    try {
      const blob = await api.users.exportParentHistory(token, {
        profileId: profileId || undefined,
        from: from || undefined,
        to: to || undefined,
        category: category || undefined,
        q: q.trim() || undefined,
        format,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `historique-parent-${new Date().toISOString().slice(0, 10)}.${format}`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(null)
    }
  }

  const maxDaySec = Math.max(1, ...(stats?.watchTimeByDay.map(d => d.watchedSec) ?? [1]))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Historique détaillé &amp; Statistiques</h1>
          <p className="text-sm text-gray-500">
            Consultez toutes les vidéos regardées, les appareils utilisés et les actions de chaque enfant.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            disabled={exporting !== null}
            className="h-9 px-3.5 rounded-xl border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {exporting === 'csv' ? 'Export…' : 'Export CSV'}
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            disabled={exporting !== null}
            className="h-9 px-3.5 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            {exporting === 'json' ? 'Export…' : 'Export JSON'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <select
          value={profileId}
          onChange={e => { setProfileId(e.target.value); setPage(1) }}
          aria-label="Filtrer par enfant"
          className="h-9 px-2.5 border border-gray-300 rounded-lg text-sm bg-white"
        >
          <option value="">Tous les enfants</option>
          {profiles.map(p => (
            <option key={p.id} value={p.id}>{p.displayName}</option>
          ))}
        </select>

        <input
          type="date"
          value={from}
          onChange={e => { setFrom(e.target.value); setPage(1) }}
          aria-label="Date de début"
          className="h-9 px-2.5 border border-gray-300 rounded-lg text-sm"
        />

        <input
          type="date"
          value={to}
          onChange={e => { setTo(e.target.value); setPage(1) }}
          aria-label="Date de fin"
          className="h-9 px-2.5 border border-gray-300 rounded-lg text-sm"
        />

        <input
          type="text"
          value={category}
          onChange={e => { setCategory(e.target.value); setPage(1) }}
          placeholder="Catégorie / tag..."
          className="h-9 px-2.5 border border-gray-300 rounded-lg text-sm"
        />

        <select
          value={actionType}
          onChange={e => { setActionType(e.target.value); setPage(1) }}
          aria-label="Filtrer par action"
          className="h-9 px-2.5 border border-gray-300 rounded-lg text-sm bg-white"
        >
          <option value="ALL">Toutes les actions</option>
          <option value="WATCH">Visionnage</option>
          <option value="PAUSE">Pause</option>
          <option value="SEARCH">Recherche</option>
          <option value="BLOCKED_ATTEMPT">Contenu bloqué</option>
          <option value="LOGIN">Connexion enfant</option>
        </select>

        <input
          type="search"
          value={q}
          onChange={e => { setQ(e.target.value); setPage(1) }}
          placeholder="Rechercher titre ou chaîne..."
          className="h-9 px-2.5 border border-gray-300 rounded-lg text-sm"
        />
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3 lg:col-span-2">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-gray-900">Temps d&apos;écran ({days} derniers jours)</h2>
                <p className="text-xs text-gray-500">
                  Total : {formatDuration(stats.totalWatchedSec)} · {stats.totalViews} vue(s)
                </p>
              </div>
              <div className="flex gap-1">
                {([7, 30] as const).map(d => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDays(d)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${days === d ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600'}`}
                  >
                    {d}j
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-end gap-1.5 h-32 pt-2">
              {stats.watchTimeByDay.map(day => {
                const pct = Math.max(4, Math.round((day.watchedSec / maxDaySec) * 100))
                return (
                  <div key={day.date} className="flex-1 flex flex-col items-center gap-1 h-full justify-end" title={`${day.date}: ${formatDuration(day.watchedSec)}`}>
                    <div
                      className="w-full bg-sky-500 rounded-t-md transition-all"
                      style={{ height: `${day.watchedSec === 0 ? 3 : pct}%` }}
                    />
                    <span className="text-[10px] text-gray-400">{day.date.slice(5)}</span>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
            <h2 className="font-semibold text-gray-900">Vidéos les plus vues</h2>
            {stats.topVideos.length === 0 ? (
              <p className="text-xs text-gray-400 py-6 text-center">Aucune donnée sur cette période.</p>
            ) : (
              <div className="space-y-2.5">
                {stats.topVideos.slice(0, 5).map((entry, idx) => (
                  <div key={entry.video.id} className="flex items-center gap-2.5">
                    <span className="text-xs font-bold text-gray-400 w-4">{idx + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-gray-900 truncate">{entry.video.title}</p>
                      <p className="text-[11px] text-gray-400 truncate">
                        {entry.video.channelName ?? 'Chaîne'} · {entry.watchCount}× · {formatDuration(entry.totalWatchedSec)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Watch History Table */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
          <h2 className="font-semibold text-gray-900">Historique de visionnage ({total})</h2>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-gray-400">Chargement…</div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-400">Aucun visionnage ne correspond à ces filtres.</div>
        ) : (
          <div className="divide-y divide-gray-100">
            {items.map(item => (
              <div key={item.id} className="flex items-center gap-3 px-5 py-3">
                <div className="w-16 h-10 bg-gray-100 rounded overflow-hidden flex-shrink-0 relative">
                  {item.video.thumbnailUrl ? (
                    <RemoteImage src={item.video.thumbnailUrl} alt="" fill className="object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-sm">🎥</div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{item.video.title}</p>
                  <p className="text-xs text-gray-500 truncate">
                    {item.video.channelName ? `${item.video.channelName} · ` : ''}
                    <span className="font-medium text-indigo-700">{item.profile.displayName}</span>
                    {item.deviceType || item.deviceName ? ` · ${[item.deviceType, item.deviceName].filter(Boolean).join(' ')}` : ''}
                  </p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-xs font-semibold text-gray-800">{formatDuration(item.durationWatchedSec)}</p>
                  <p className="text-[11px] text-gray-400">
                    {new Date(item.watchedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {pages > 1 && (
          <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between text-xs">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-gray-200 disabled:opacity-40"
            >
              Précédent
            </button>
            <span className="text-gray-500">Page {page} / {pages}</span>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => setPage(p => Math.min(pages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-gray-200 disabled:opacity-40"
            >
              Suivant
            </button>
          </div>
        )}
      </div>

      {/* Recent Actions Log */}
      {activityEvents.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-100">
            <h2 className="font-semibold text-gray-900">Journal des actions récentes</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {activityEvents.map(ev => (
              <div key={ev.id} className="flex items-center justify-between px-5 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-indigo-700">{ev.profile.displayName}</span>
                  {' · '}
                  <span className="font-medium text-gray-800">{ACTION_LABELS[ev.actionType] ?? ev.actionType}</span>
                  {ev.video?.title ? ` — ${ev.video.title}` : ''}
                  {ev.deviceName || ev.deviceType ? ` (${[ev.deviceType, ev.deviceName].filter(Boolean).join(' ')})` : ''}
                </div>
                <span className="text-gray-400">
                  {new Date(ev.occurredAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
