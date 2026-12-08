import React, { memo } from 'react'
import { Image, type ImageProps, type ImageContentFit } from 'expo-image'

const DEFAULT_BLURHASH = 'L14#Y~Rj00ay~qofM{ay00of00WB'

interface Props extends Omit<ImageProps, 'source' | 'contentFit'> {
  uri: string
  contentFit?: ImageContentFit
  recyclingKey?: string
  priority?: 'low' | 'normal' | 'high'
  variant?: 'card' | 'hero'
}

/**
 * Converts heavy 4:3 YouTube thumbnails (hqdefault/sddefault/maxresdefault) into lightweight
 * native 16:9 mqdefault thumbnails (320x180, ~15 KB, no black letterbox bars) for row/grid cards.
 */
export function optimizeThumbnailUri(uri: string, variant: 'card' | 'hero' = 'card'): string {
  if (!uri) return uri
  if (variant === 'card' && /^https?:\/\/(i|img)\.youtube\.com\/vi\//i.test(uri)) {
    return uri.replace(/\/(maxresdefault|sddefault|hqdefault)\.jpg(\?.*)?$/i, '/mqdefault.jpg$2')
  }
  return uri
}

/**
 * Glide-backed (Android) image component with memory+disk caching, automatic downscaling,
 * and dark skeleton placeholder to keep memory low and scrolling smooth on Google TV devices.
 */
export const OptimizedImage = memo(function OptimizedImage({
  uri,
  contentFit = 'cover',
  recyclingKey,
  transition = 0,
  priority = 'normal',
  variant = 'card',
  placeholder,
  style,
  allowDownscaling = true,
  ...rest
}: Props) {
  const optimizedUri = optimizeThumbnailUri(uri, variant)

  return (
    <Image
      {...rest}
      source={{ uri: optimizedUri }}
      contentFit={contentFit}
      cachePolicy="memory-disk"
      recyclingKey={recyclingKey ?? optimizedUri}
      transition={transition}
      priority={priority}
      allowDownscaling={allowDownscaling}
      placeholder={placeholder ?? { blurhash: DEFAULT_BLURHASH }}
      placeholderContentFit="cover"
      style={[{ backgroundColor: '#111827' }, style]}
    />
  )
})

/**
 * Preloads a capped batch of remote thumbnails into expo-image memory/disk cache
 * without saturating low-RAM Android TV devices.
 */
export function prefetchImages(uris: Array<string | null | undefined>, maxCount = 10): void {
  const valid = Array.from(
    new Set(
      uris
        .filter((u): u is string => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://')))
        .map((u) => optimizeThumbnailUri(u, 'card')),
    ),
  )
  if (valid.length === 0) return
  void Image.prefetch(valid.slice(0, maxCount), 'memory-disk').catch(() => {})
}
