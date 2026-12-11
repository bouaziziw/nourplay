const APP_ORIGIN = process.env.EXPO_PUBLIC_APP_URL ?? 'https://nour-play.app'

const DIRECT_MEDIA_EXTENSIONS = ['.mp4', '.m3u8', '.mpd', '.webm', '.mov', '.mkv']
const UNSUPPORTED_MEDIA_EXTENSIONS = ['.avi', '.flv', '.wmv', '.rmvb', '.3gp', '.vob', '.ogv']

function getUrlExtension(raw: string): string | null {
  try {
    const u = new URL(raw)
    const pathname = u.pathname.toLowerCase()
    const match = pathname.match(/(\.[a-z0-9]{2,5})$/)
    return match ? match[1] : null
  } catch {
    return null
  }
}

export function validateVideoPlaybackUrl(raw: unknown): {
  valid: boolean
  url: string
  isDirect: boolean
  errorMessage?: string
} {
  if (typeof raw !== 'string' || !raw.trim()) {
    return {
      valid: false,
      url: '',
      isDirect: false,
      errorMessage: 'Aucune source vidéo disponible pour ce contenu.',
    }
  }

  const trimmed = raw.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return {
      valid: false,
      url: trimmed,
      isDirect: false,
      errorMessage: 'Le lien de cette vidéo est invalide ou incomplet.',
    }
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      url: trimmed,
      isDirect: false,
      errorMessage: `Protocole vidéo non pris en charge (${parsed.protocol.replace(':', '')}).`,
    }
  }

  const ext = getUrlExtension(trimmed)
  if (ext && UNSUPPORTED_MEDIA_EXTENSIONS.includes(ext)) {
    return {
      valid: false,
      url: trimmed,
      isDirect: false,
      errorMessage: `Format vidéo (${ext.toUpperCase()}) non compatible avec ce lecteur TV. Formats supportés : MP4, HLS, DASH, YouTube, Vimeo, Dailymotion.`,
    }
  }

  const isDirect = Boolean(ext && DIRECT_MEDIA_EXTENSIONS.includes(ext))
  return { valid: true, url: trimmed, isDirect }
}

export function detectContentType(raw: string): 'hls' | 'dash' | 'progressive' {
  const lower = raw.toLowerCase()
  if (lower.includes('.m3u8')) return 'hls'
  if (lower.includes('.mpd')) return 'dash'
  return 'progressive'
}

export function formatNativePlayerError(rawMessage?: string): string {
  const msg = (rawMessage || '').toLowerCase()
  if (msg.includes('codec') || msg.includes('decoder') || msg.includes('format') || msg.includes('mime')) {
    return 'Le format ou le codec de cette vidéo n’est pas compatible avec votre téléviseur.'
  }
  if (msg.includes('network') || msg.includes('timeout') || msg.includes('connect') || msg.includes('http')) {
    return 'Connexion réseau instable ou flux vidéo inaccessible. Vérifiez votre Wi-Fi.'
  }
  if (msg.includes('memory') || msg.includes('oom') || msg.includes('alloc')) {
    return 'Mémoire insuffisante sur l’appareil pour décoder cette vidéo.'
  }
  return rawMessage || 'Impossible de lire cette vidéo sur votre appareil.'
}

export function buildSafeEmbedUrl(raw: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  try {
    const u = new URL(raw)

    if (
      u.hostname.includes('youtube.com') ||
      u.hostname.includes('youtube-nocookie.com') ||
      u.hostname.includes('youtu.be')
    ) {
      let videoId = ''
      if (u.pathname.startsWith('/embed/')) {
        videoId = u.pathname.replace('/embed/', '').split('/')[0]
      } else if (u.pathname.startsWith('/shorts/')) {
        videoId = u.pathname.replace('/shorts/', '').split('/')[0]
      } else if (u.pathname.startsWith('/live/')) {
        videoId = u.pathname.replace('/live/', '').split('/')[0]
      } else if (u.searchParams.has('v')) {
        videoId = u.searchParams.get('v') ?? ''
      } else if (u.hostname.includes('youtu.be')) {
        videoId = u.pathname.slice(1).split('/')[0]
      }
      if (!videoId) return raw
      const params = new URLSearchParams({
        rel: '0',
        modestbranding: '1',
        enablejsapi: '1',
        playsinline: '1',
        autoplay: '1',
        fs: '0',
        iv_load_policy: '3',
        disablekb: '1',
        origin: APP_ORIGIN,
      })
      return `https://www.youtube.com/embed/${videoId}?${params}`
    }

    if (u.hostname.includes('vimeo.com')) {
      const videoId = u.pathname.split('/').filter(Boolean).pop()
      if (!videoId) return raw
      return `https://player.vimeo.com/video/${videoId}?dnt=1&byline=0&title=0&portrait=0&autoplay=1&playsinline=1&api=1`
    }

    if (u.hostname.includes('dailymotion.com') || u.hostname.includes('dai.ly')) {
      const videoId = u.pathname.split('/').filter(Boolean).pop()
      if (!videoId) return raw
      return `https://www.dailymotion.com/embed/video/${videoId}?sharing-enable=false&ui-logo=false&autoplay=1&api=postMessage`
    }

    return raw
  } catch {
    return raw
  }
}

export interface VideoQualityOption {
  label: string
  width: number
  height: number
}

export function formatQualityLabel(height?: number | null): string {
  if (!height || height <= 0) return 'Auto'
  if (height >= 2160) return '4K'
  return `${height}p`
}

export function pickQualityOptions(
  tracks: Array<{ size?: { width?: number; height?: number } | null; isSupported?: boolean }>,
): VideoQualityOption[] {
  const byHeight = new Map<number, VideoQualityOption>()
  for (const track of tracks) {
    if (track.isSupported === false) continue
    const width = track.size?.width ?? 0
    const height = track.size?.height ?? 0
    if (width <= 0 || height <= 0) continue
    const existing = byHeight.get(height)
    if (!existing || width > existing.width) {
      byHeight.set(height, {
        label: formatQualityLabel(height),
        width,
        height,
      })
    }
  }
  return Array.from(byHeight.values()).sort((a, b) => b.height - a.height)
}

/**
 * YouTube IFrame API error codes / DOM reasons mapped to a child-safe, parent-actionable state.
 * 2 = invalid id, 5 = HTML5 error, 100 = removed/private, 101/150 = embedding disabled by owner.
 * Age / region restrictions surface as 'restricted' (DOM reason text). No workaround is attempted.
 */
export type EmbedErrorKind = 'embed-disabled' | 'removed' | 'restricted' | 'invalid' | 'unknown'

export interface EmbedErrorInfo {
  kind: EmbedErrorKind
  /** True when retrying can never help: skip to the next video and flag it to the parent. */
  permanent: boolean
  message: string
}

export function classifyEmbedError(codeOrReason: unknown): EmbedErrorInfo {
  const raw = String(codeOrReason ?? '').trim().toLowerCase()
  const code = Number(raw)
  if (code === 101 || code === 150 || /autres sites|other websites|embedd?ing|int[ée]gr/.test(raw)) {
    return {
      kind: 'embed-disabled',
      permanent: true,
      message: "Cette vidéo n'est pas disponible dans NourPlay : son propriétaire a désactivé la lecture sur d'autres sites.",
    }
  }
  if (code === 100 || /priv[ée]e|private|supprim|removed|deleted|n'existe/.test(raw)) {
    return { kind: 'removed', permanent: true, message: 'Cette vidéo a été supprimée ou rendue privée.' }
  }
  if (/âge|age|r[ée]gion|pays|country|region|restricted|confirm/.test(raw)) {
    return { kind: 'restricted', permanent: true, message: "Cette vidéo n'est pas disponible dans votre région ou pour votre âge." }
  }
  if (code === 2) {
    return { kind: 'invalid', permanent: true, message: 'Le lien de cette vidéo est invalide.' }
  }
  return { kind: 'unknown', permanent: false, message: 'Lecture interrompue. Réessayez dans un instant.' }
}

const ALLOWED_EMBED_HOSTS = [
  'youtube.com',
  'youtube-nocookie.com',
  'youtu.be',
  'vimeo.com',
  'dailymotion.com',
  'accounts.google.com',
]

/**
 * Child-lock navigation policy for the player WebView.
 * Sub-frames: any http(s). Top frame: only whitelisted hosts, and on YouTube only the
 * /embed/ player (never /watch, channel pages, or the "Watch on YouTube" target).
 */
export function isAllowedEmbedNavigationUrl(url: string, isTopFrame = true): boolean {
  if (!url || url === 'about:blank' || url.startsWith('data:')) return true
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    if (!isTopFrame) return true
    const host = parsed.hostname
    if (!ALLOWED_EMBED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return false
    if (host === 'youtube.com' || host.endsWith('.youtube.com') || host.endsWith('youtube-nocookie.com')) {
      return parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/s/')
    }
    if (host === 'youtu.be') return false
    return true
  } catch {
    return false
  }
}
