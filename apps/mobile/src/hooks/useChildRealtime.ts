import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { io } from 'socket.io-client'
import { API_URL } from '../api'
import { createChildRealtime, type RemoteCommand } from '../utils/childRealtime'

interface Options {
  token: string | null
  profileId: string | null | undefined
  /** Re-read server state and apply it (idempotent). */
  sync: () => Promise<void> | void
  onCommand?: (cmd: RemoteCommand, latencyMs: number | null) => void
}

/** Last measured parent-action -> device latencies (ms), exposed for diagnostics / measurement. */
export const realtimeLatencySamples: number[] = []

function socketBaseUrl(): string {
  return API_URL.replace(/\/api\/v1\/?$/, '')
}

/**
 * Keeps a child session in sync with the server on phone and Android TV: socket events for speed,
 * short polling as the safety net, immediate resync when the app returns to the foreground.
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
        io(`${socketBaseUrl()}/cast`, {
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
          realtimeLatencySamples.push(latencyMs)
          if (realtimeLatencySamples.length > 50) realtimeLatencySamples.shift()
        }
        commandRef.current?.(cmd, latencyMs)
      },
    })

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') controller.notify('visible')
    })
    return () => {
      sub.remove()
      controller.stop()
      setConnected(false)
    }
  }, [token, profileId])

  return { connected }
}
