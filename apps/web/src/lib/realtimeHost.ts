/**
 * Hosted builds (Vercel) run the API as serverless functions: they cannot hold a WebSocket, so every
 * `wss://…/socket.io` attempt fails (console noise + wasted connections). There the realtime layer
 * relies on polling alone, which the controllers already do as their safety net.
 * Set NEXT_PUBLIC_REALTIME_SOCKET=on to force sockets (e.g. a dedicated realtime host).
 */
export function canHoldSocket(): boolean {
  if (process.env.NEXT_PUBLIC_REALTIME_SOCKET === 'on') return true
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  return !(host.endsWith('vercel.app') || host.endsWith('nour-play.app'))
}
