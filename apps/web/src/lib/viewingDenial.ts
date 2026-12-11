export type ViewingDenialKind = 'BLOCKED' | 'DAILY_LIMIT' | 'OUTSIDE_SCHEDULE' | 'BEDTIME'

/**
 * Maps a server 403 on a playback read to the rule that denied it (messages come from the API's
 * viewing policy). Returns null for anything else so callers keep their generic error handling.
 */
export function classifyViewingDenial(status: number | undefined, message: string | undefined): ViewingDenialKind | null {
  if (status !== 403 || !message) return null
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
