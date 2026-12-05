'use client'

import { useEffect, useState, useCallback } from 'react'
import { api, TvSessionInfo } from '../lib/api'

interface TvCastRemoteModalProps {
  token: string
  videoId?: string
  videoTitle?: string
  open: boolean
  onClose: () => void
}

export function TvCastRemoteModal({
  token,
  videoId,
  videoTitle,
  open,
  onClose,
}: TvCastRemoteModalProps) {
  const [sessions, setSessions] = useState<TvSessionInfo[]>([])
  const [selectedId, setSelectedId] = useState<string>('')
  const [pairingCode, setPairingCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [statusMsg, setStatusMsg] = useState('')

  const loadSessions = useCallback(async () => {
    if (!token) return
    try {
      const list = await api.tvCast.listSessions(token)
      setSessions(list)
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id)
      }
    } catch {
      // ignore
    }
  }, [token, selectedId])

  useEffect(() => {
    if (open) void loadSessions()
  }, [open, loadSessions])

  if (!open) return null

  const selected = sessions.find(s => s.id === selectedId) ?? sessions[0] ?? null

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pairingCode.trim() || loading) return
    setLoading(true)
    setError('')
    setStatusMsg('')
    try {
      const paired = await api.tvCast.pair(token, pairingCode.trim().toUpperCase())
      setPairingCode('')
      setSelectedId(paired.id)
      setStatusMsg(`TV « ${paired.deviceName} » jumelée !`)
      await loadSessions()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code invalide ou expiré.')
    } finally {
      setLoading(false)
    }
  }

  const sendCmd = async (
    type: 'PLAY_VIDEO' | 'QUEUE_ADD' | 'QUEUE_NEXT' | 'PLAY' | 'PAUSE' | 'SET_VOLUME' | 'MUTE' | 'STOP',
    extra?: { videoId?: string; volume?: number },
  ) => {
    if (!selected) return
    setError('')
    try {
      const updated = await api.tvCast.sendCommand(token, selected.id, { type, ...extra })
      setSessions(prev => prev.map(s => (s.id === updated.id ? updated : s)))
      setStatusMsg(`Commande ${type} envoyée à ${selected.deviceName}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’envoyer la commande.')
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Diffuser sur TV">
      <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">📺 Diffuser et contrôler une TV</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="text-gray-400 hover:text-gray-600 text-lg">✕</button>
        </div>

        {error && <div className="bg-red-50 text-red-700 text-xs p-2.5 rounded-lg">{error}</div>}
        {statusMsg && <div className="bg-sky-50 text-sky-800 text-xs p-2.5 rounded-lg">{statusMsg}</div>}

        <form onSubmit={handlePair} className="space-y-2">
          <label className="block text-xs font-semibold text-gray-700">
            Jumeler une TV (code à 6 caractères affiché sur /tv)
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={6}
              value={pairingCode}
              onChange={e => setPairingCode(e.target.value.toUpperCase())}
              placeholder="EX: AB12CD"
              className="flex-1 h-9 px-3 border border-gray-300 rounded-lg text-sm font-mono uppercase"
            />
            <button
              type="submit"
              disabled={loading || pairingCode.trim().length !== 6}
              className="h-9 px-4 bg-indigo-600 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
            >
              Jumeler
            </button>
          </div>
        </form>

        {sessions.length > 0 && (
          <div className="space-y-3 border-t border-gray-100 pt-3">
            <select
              value={selected?.id ?? ''}
              onChange={e => setSelectedId(e.target.value)}
              className="w-full h-9 px-2.5 border border-gray-300 rounded-lg text-sm"
            >
              {sessions.map(s => (
                <option key={s.id} value={s.id}>
                  {s.deviceName} ({s.pairingCode})
                </option>
              ))}
            </select>

            {videoId && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void sendCmd('PLAY_VIDEO', { videoId })}
                  className="flex-1 h-9 bg-sky-600 text-white text-xs font-semibold rounded-lg hover:bg-sky-700"
                >
                  ▶ Lire {videoTitle ? `« ${videoTitle.slice(0, 18)}… »` : 'sur la TV'}
                </button>
                <button
                  type="button"
                  onClick={() => void sendCmd('QUEUE_ADD', { videoId })}
                  className="h-9 px-3 border border-gray-300 text-xs font-semibold rounded-lg hover:bg-gray-50"
                >
                  + File
                </button>
              </div>
            )}

            <div className="grid grid-cols-4 gap-2">
              <button type="button" onClick={() => void sendCmd('PLAY')} className="h-9 bg-gray-100 rounded-lg text-xs font-semibold hover:bg-gray-200">▶ Lecture</button>
              <button type="button" onClick={() => void sendCmd('PAUSE')} className="h-9 bg-gray-100 rounded-lg text-xs font-semibold hover:bg-gray-200">⏸ Pause</button>
              <button type="button" onClick={() => void sendCmd('QUEUE_NEXT')} className="h-9 bg-gray-100 rounded-lg text-xs font-semibold hover:bg-gray-200">⏭ Suiv.</button>
              <button type="button" onClick={() => void sendCmd('STOP')} className="h-9 bg-red-50 text-red-700 rounded-lg text-xs font-semibold hover:bg-red-100">⏹ Stop</button>
            </div>

            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void sendCmd('MUTE')} className="h-8 px-3 border border-gray-300 rounded-lg text-xs">
                {selected?.playbackState?.muted ? '🔊 Réactiver' : '🔇 Muet'}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={selected?.playbackState?.volume ?? 100}
                onChange={e => void sendCmd('SET_VOLUME', { volume: Number(e.target.value) })}
                aria-label="Volume TV"
                className="flex-1"
              />
              <span className="text-xs text-gray-500 w-9 text-right">{selected?.playbackState?.volume ?? 100}%</span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
