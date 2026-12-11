export type ViewingDenialKind = 'BLOCKED' | 'DAILY_LIMIT' | 'OUTSIDE_SCHEDULE' | 'BEDTIME'

const KINDS: readonly ViewingDenialKind[] = ['BLOCKED', 'DAILY_LIMIT', 'OUTSIDE_SCHEDULE', 'BEDTIME']

/**
 * Maps a server 403 on a playback read to the rule that denied it. Uses the API's structured
 * `code: 'VIEWING_DENIED'` + `reason`; falls back to the French message for older servers.
 * Returns null for anything else so callers keep their generic error handling.
 */
export function classifyViewingDenial(
  status: number | undefined,
  message: string | undefined,
  info?: { code?: string; reason?: string },
): ViewingDenialKind | null {
  if (status !== 403) return null
  if (info?.code === 'VIEWING_DENIED') {
    return KINDS.find((k) => k === info.reason) ?? null
  }
  if (!message) return null
  const m = message.toLowerCase()
  if (m.includes('limite de temps quotidienne')) return 'DAILY_LIMIT'
  if (m.includes('plages horaires')) return 'OUTSIDE_SCHEDULE'
  if (m.includes('mode coucher')) return 'BEDTIME'
  if (m.includes('pause') || m.includes('bloqué')) return 'BLOCKED'
  return null
}

export const VIEWING_DENIAL_COPY: Record<ViewingDenialKind, { emoji: string; title: string; message: string }> = {
  DAILY_LIMIT: { emoji: '🌟', title: 'Objectif du jour atteint', message: 'Tu as regardé assez de vidéos pour aujourd’hui. À demain !' },
  OUTSIDE_SCHEDULE: { emoji: '⏰', title: 'Ce n’est pas encore l’heure', message: 'Les vidéos ne sont pas disponibles à cette heure-ci. Reviens plus tard !' },
  BEDTIME: { emoji: '🌙', title: 'C’est l’heure de dormir', message: 'Le mode coucher est activé. Bonne nuit !' },
  BLOCKED: { emoji: '⏸️', title: 'Pause', message: 'Un parent a mis le visionnage en pause.' },
}
