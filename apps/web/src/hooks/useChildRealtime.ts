'use client'

import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { createChildRealtime, type RemoteCommand } from '../lib/childRealtime'
import { canHoldSocket } from '../lib/realtimeHost'

interface Options {
  token: string | null
  profileId: string | null | undefined
  /** Re-read server state and apply it (idempotent). */
  sync: () => Promise<void> | void
  onCommand?: (cmd: RemoteCommand) => void
}

declare global {
  interface Window {
    /** Last measured parent-action -> device latencies (ms), for diagnostics / E2E measurement. */
    __nourplayRealtimeLatency?: number[]
  }
}

/** Same resolution as lib/api.ts: the socket must reach the API, not the Next dev server. */
function apiBaseUrl(): string {
  const apiEnv = process.env.NEXT_PUBLIC_API_URL
  if (apiEnv && apiEnv.startsWith('http')) return apiEnv.replace(/\/api\/v1\/?$/, '')
  if (typeof window !== 'undefined') {
    const host = window.location.hostname
    // Hosted builds reach the API through a same-origin proxy (relative NEXT_PUBLIC_API_URL).
    if (apiEnv?.startsWith('/') || host.endsWith('vercel.app') || host.endsWith('nour-play.app')) {
      return window.location.origin
    }
  }
  return 'http://localhost:4000'
}

/**
 * Keeps a child session in sync with the server: socket events for speed, short polling as the
 * safety net (see lib/childRealtime). Mount once in the child layout so every child page is covered.
 */
export function useChildRealtime({ token, profileId, sync, onCommand }: Options): { connected: boolean } {
  const [connected, setConnected] = useState(false)
  const syncRef = useRef(sync)
  const commandRef = useRef(onCommand)
  syncRef.current = sync
  commandRef.current = onCommand

  useEffect(() => {
    if (!token || !profileId) return
    const controller = createChildRealtime({
      profileId,
      createSocket: () =>
        canHoldSocket()
          ? io(`${apiBaseUrl()}/cast`, {
              auth: { token },
              transports: ['websocket', 'polling'],
              reconnection: true,
              reconnectionDelay: 1_000,
              reconnectionDelayMax: 30_000,
            })
          : null,
      sync: () => syncRef.current(),
      onConnectionChange: setConnected,
      onCommand: (cmd, latencyMs) => {
        if (latencyMs !== null && latencyMs >= 0 && latencyMs < 60_000) {
          const store = (window.__nourplayRealtimeLatency ??= [])
          store.push(latencyMs)
          if (store.length > 50) store.shift()
        }
        commandRef.current?.(cmd)
      },
    })

    const onOnline = () => controller.notify('online')
    const onVisible = () => {
      if (document.visibilityState === 'visible') controller.notify('visible')
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      controller.stop()
      setConnected(false)
    }
  }, [token, profileId])

  return { connected }
}
