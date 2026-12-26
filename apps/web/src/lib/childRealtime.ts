/**
 * Framework-free realtime controller for a child session.
 *
 * Server state is the source of truth: a socket event only *accelerates* a resync, and a short
 * poll covers every gap (socket down, missed event, offline/resume).
 *   - socket connected  -> consistency check every `pollSlowMs`
 *   - socket down       -> poll every `pollFastMs`
 *   - connect / online / tab visible -> immediate resync
 */

export interface RemoteCommand {
  type?: string
  profileId?: string
  reason?: string
  dailyLimitMin?: number | null
  sessionLimitMin?: number | null
  /** Server timestamp (ms) set when the event was emitted. */
  ts?: number
}

/** Minimal socket surface we depend on (socket.io-client satisfies it). */
export interface RealtimeSocket {
  on(event: string, handler: (...args: any[]) => void): unknown
  emit(event: string, ...args: any[]): unknown
  disconnect(): unknown
}

export interface ChildRealtimeOptions {
  profileId: string
  /** Returns null when no socket can be held (serverless hosting): the poll then runs alone. */
  createSocket: () => RealtimeSocket | null
  /** Re-reads the profile from the server and applies it. Must be idempotent. */
  sync: (reason: 'connect' | 'event' | 'poll' | 'online' | 'visible') => Promise<void> | void
  /** Called for each command addressed to this profile (after the sync is triggered). */
  onCommand?: (cmd: RemoteCommand, latencyMs: number | null) => void
  onConnectionChange?: (connected: boolean) => void
  pollFastMs?: number
  pollSlowMs?: number
  now?: () => number
  setIntervalFn?: (fn: () => void, ms: number) => unknown
  clearIntervalFn?: (handle: unknown) => void
}

export interface ChildRealtime {
  stop(): void
  isConnected(): boolean
  /** Call on window 'online' / visibility 'visible'. */
  notify(reason: 'online' | 'visible'): void
}

export function createChildRealtime(opts: ChildRealtimeOptions): ChildRealtime {
  const pollFastMs = opts.pollFastMs ?? 5_000
  const pollSlowMs = opts.pollSlowMs ?? 30_000
  const now = opts.now ?? Date.now
  const setIv = opts.setIntervalFn ?? ((fn, ms) => setInterval(fn, ms))
  const clearIv = opts.clearIntervalFn ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>))

  let connected = false
  let stopped = false
  let timer: unknown = null

  // Consecutive failed syncs (API down). The poll backs off exponentially (x2 per failure, capped at 60 s)
  // instead of hammering an unreachable server every few seconds, and snaps back after the first success.
  let failures = 0
  const MAX_BACKOFF_MS = 60_000

  const run = (reason: Parameters<ChildRealtimeOptions['sync']>[0]) => {
    if (stopped) return
    const onResult = (ok: boolean) => {
      if (stopped) return
      const before = failures
      failures = ok ? 0 : Math.min(failures + 1, 6)
      if (failures !== before) schedule()
    }
    try {
      void Promise.resolve(opts.sync(reason)).then(() => onResult(true), () => onResult(false))
    } catch {
      // A failing sync must never break the loop; the next tick retries.
      onResult(false)
    }
  }

  const schedule = () => {
    if (timer !== null) clearIv(timer)
    const base = connected ? pollSlowMs : pollFastMs
    timer = setIv(() => run('poll'), Math.min(base * 2 ** failures, Math.max(MAX_BACKOFF_MS, base)))
  }

  const setConnected = (value: boolean) => {
    if (connected === value) return
    connected = value
    opts.onConnectionChange?.(value)
    schedule()
  }

  const socket = opts.createSocket()
  socket?.on('connect', () => {
    socket.emit('join-child-session', { profileId: opts.profileId })
    setConnected(true)
    run('connect') // resync: events emitted while we were down are lost
  })
  socket?.on('disconnect', () => setConnected(false))
  socket?.on('connect_error', () => setConnected(false))
  socket?.on('child:remote-command', (cmd: RemoteCommand) => {
    if (stopped || !cmd || (cmd.profileId && cmd.profileId !== opts.profileId)) return
    const latency = typeof cmd.ts === 'number' ? now() - cmd.ts : null
    run('event')
    opts.onCommand?.(cmd, latency)
  })

  schedule()
  run('poll') // initial state, before the socket is even connected

  return {
    stop() {
      stopped = true
      if (timer !== null) clearIv(timer)
      timer = null
      try {
        socket?.disconnect()
      } catch {
        // already closed
      }
    },
    isConnected: () => connected,
    notify(reason) {
      run(reason)
    },
  }
}
