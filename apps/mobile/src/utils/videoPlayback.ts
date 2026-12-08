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
