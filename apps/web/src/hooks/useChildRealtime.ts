'use client'

import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { createChildRealtime, type RemoteCommand } from '../lib/childRealtime'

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

function apiBaseUrl(): string {
  const apiEnv = process.env.NEXT_PUBLIC_API_URL
  if (apiEnv && apiEnv.startsWith('http')) return apiEnv.replace(/\/api\/v1\/?$/, '')
  return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4000'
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
        io(`${apiBaseUrl()}/cast`, {
          auth: { token },
          transports: ['websocket', 'polling'],
          reconnection: true,
          reconnectionDelay: 1_000,
          reconnectionDelayMax: 10_000,
        }),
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
