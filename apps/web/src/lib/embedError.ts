/**
 * YouTube IFrame API error codes mapped to a child-safe, parent-actionable state.
 * 2 = invalid id, 5 = HTML5 error, 100 = removed/private, 101/150 = embedding disabled by owner.
 * No workaround is attempted: the video is reported as unavailable and skipped.
 */
export type EmbedErrorKind = 'embed-disabled' | 'removed' | 'invalid' | 'unknown'

export interface EmbedErrorInfo {
  kind: EmbedErrorKind
  /** Retrying can never help: skip to the next video. */
  permanent: boolean
  message: string
}

export function classifyEmbedError(code: unknown): EmbedErrorInfo {
  const n = Number(code)
  if (n === 101 || n === 150) {
    return {
      kind: 'embed-disabled',
      permanent: true,
      message: "Cette vidéo n'est pas disponible dans NourPlay : son propriétaire a désactivé la lecture sur d'autres sites.",
    }
  }
  if (n === 100) {
    return { kind: 'removed', permanent: true, message: 'Cette vidéo a été supprimée ou rendue privée.' }
  }
  if (n === 2) {
    return { kind: 'invalid', permanent: true, message: 'Le lien de cette vidéo est invalide.' }
  }
  return { kind: 'unknown', permanent: false, message: 'Lecture interrompue. Réessayez dans un instant.' }
}

/** Extracts a YouTube IFrame API error code from a postMessage payload, or null. */
export function parseYouTubeErrorMessage(origin: string, data: unknown): number | null {
  try {
    const host = new URL(origin).hostname
    if (host !== 'www.youtube.com' && host !== 'www.youtube-nocookie.com') return null
  } catch {
    return null
  }
  let payload: unknown = data
  if (typeof data === 'string') {
    try {
      payload = JSON.parse(data)
    } catch {
      return null
    }
  }
  if (!payload || typeof payload !== 'object') return null
  const p = payload as { event?: unknown; info?: unknown }
  if (p.event === 'onError' && typeof p.info === 'number') return p.info
  return null
}
