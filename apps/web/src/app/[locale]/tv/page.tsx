'use client'

import { useEffect, useState, useRef } from 'react'
import { io } from 'socket.io-client'
import QRCode from 'qrcode'
import { api, TvSessionInfo } from '../../../lib/api'
import { VideoPlayer } from '../../../components/VideoPlayer'
import { RemoteImage } from '../../../components/RemoteImage'
import { canHoldSocket } from '../../../lib/realtimeHost'

function getSocketBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const apiEnv = process.env.NEXT_PUBLIC_API_URL
    if (apiEnv && apiEnv.startsWith('http')) {
      return apiEnv.replace(/\/api\/v1\/?$/, '')
    }
    return window.location.origin
  }
  return 'http://localhost:4000'
}

export default function TvReceiverPage() {
  const [session, setSession] = useState<TvSessionInfo | null>(null)
  const [qrUrl, setQrUrl] = useState('')
  const [error, setError] = useState('')
  const playerContainerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let active = true
    api.tvCast.createSession('TV Salon NourPlay')
      .then(async created => {
        if (!active) return
        setSession(created)
        const qr = await QRCode.toDataURL(created.qrPayload || `nourplay://tv-pair?code=${created.pairingCode}`, {
          width: 240,
          margin: 2,
        }).catch(() => '')
        if (active && qr) setQrUrl(qr)
      })
      .catch(() => {
        if (active) setError('Impossible d’initialiser la session TV.')
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!session?.pairingCode) return
    // Serverless hosting cannot hold a socket: the 4 s poll below is then the only channel.
    const socket = canHoldSocket()
      ? io(`${getSocketBaseUrl()}/cast`, {
          auth: { pairingCode: session.pairingCode },
          transports: ['websocket', 'polling'],
        })
      : null

    socket?.on('tv:paired', () => {
      void api.tvCast.getByCode(session.pairingCode).then(setSession).catch(() => {})
    })

    socket?.on('tv:command', (cmd: Partial<TvSessionInfo>) => {
      setSession(prev => prev ? {
        ...prev,
        currentVideoId: cmd.currentVideoId !== undefined ? cmd.currentVideoId : prev.currentVideoId,
        queue: cmd.queue ?? prev.queue,
        playbackState: cmd.playbackState ?? prev.playbackState,
        status: cmd.status ?? prev.status,
      } : prev)
    })

    socket?.on('tv:disconnected', () => {
      setSession(prev => prev ? { ...prev, status: 'WAITING', currentVideoId: null, queue: [] } : prev)
    })

    // Lightweight polling fallback every 4s for serverless environments
    const poll = setInterval(() => {
      void api.tvCast.getByCode(session.pairingCode).then(setSession).catch(() => {})
    }, 4000)

    return () => {
      clearInterval(poll)
      socket?.disconnect()
    }
  }, [session?.pairingCode])

  const currentVideo = session?.queue?.find(v => v.videoId === session.currentVideoId) ?? session?.queue?.[0] ?? null

  if (error) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-8 text-center">
        <div>
          <p className="text-xl font-bold mb-2">TV NourPlay</p>
          <p className="text-red-400 text-sm">{error}</p>
        </div>
      </div>
    )
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
        <p className="text-sm text-slate-300">Préparation du récepteur TV…</p>
      </div>
    )
  }

  return (
    <div ref={playerContainerRef} className="min-h-screen bg-slate-950 text-white p-6 flex flex-col">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold">📺 Récepteur TV NourPlay</h1>
          <p className="text-xs text-slate-400">
            Statut : {session.status === 'WAITING' ? 'En attente de jumelage parent' : `Connectée (${session.deviceName})`}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-2 text-right">
          <p className="text-[11px] text-slate-400">Code de jumelage</p>
          <p className="text-lg font-mono font-extrabold tracking-widest text-sky-400">{session.pairingCode}</p>
        </div>
      </div>

      {!currentVideo ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-6 text-center max-w-md mx-auto">
          {qrUrl && (
            <div className="bg-white p-4 rounded-2xl">
              <RemoteImage src={qrUrl} alt="QR code de jumelage TV" width={200} height={200} />
            </div>
          )}
          <div className="space-y-2">
            <p className="text-lg font-semibold">Scannez le QR code ou saisissez le code</p>
            <p className="text-3xl font-mono font-black tracking-[0.3em] text-sky-400">{session.pairingCode}</p>
            <p className="text-xs text-slate-400">
              Dans l&apos;application NourPlay (mode Parent), ouvrez « Diffuser sur TV » et entrez ce code pour contrôler la lecture et la file d&apos;attente.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 flex-1">
          <div className="lg:col-span-3 space-y-3">
            <VideoPlayer
              key={currentVideo.videoId}
              embedUrl={currentVideo.embedUrl}
              title={currentVideo.title}
              tvMode
              startAt={session.playbackState?.positionSec ?? 0}
            />
            <div className="flex items-center justify-between bg-slate-900 rounded-xl p-4 border border-slate-800">
              <div>
                <h2 className="font-bold text-lg">{currentVideo.title}</h2>
                <p className="text-xs text-slate-400">
                  {session.playbackState?.playing ? '▶ Lecture en cours' : '⏸ En pause'}
                  {' · '}Volume : {session.playbackState?.muted ? 'Muet' : `${session.playbackState?.volume ?? 100}%`}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-200">File d&apos;attente ({session.queue.length})</h3>
            <div className="space-y-2 max-h-[60vh] overflow-y-auto">
              {session.queue.map((item, idx) => (
                <div
                  key={item.videoId}
                  className={`p-2.5 rounded-xl border text-xs ${
                    item.videoId === currentVideo.videoId
                      ? 'bg-sky-950/60 border-sky-500 text-white'
                      : 'bg-slate-800/60 border-slate-700 text-slate-300'
                  }`}
                >
                  <span className="font-bold mr-1.5">{idx + 1}.</span>
                  {item.title}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
