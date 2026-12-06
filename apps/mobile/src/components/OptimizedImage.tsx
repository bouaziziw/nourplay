import React, { memo } from 'react'
import { Image, type ImageProps, type ImageContentFit } from 'expo-image'

const DEFAULT_BLURHASH = 'L14#Y~Rj00ay~qofM{ay00of00WB'

interface Props extends Omit<ImageProps, 'source' | 'contentFit'> {
  uri: string
  contentFit?: ImageContentFit
  recyclingKey?: string
  priority?: 'low' | 'normal' | 'high'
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
  placeholder,
  style,
  allowDownscaling = true,
  ...rest
}: Props) {
  return (
    <Image
      {...rest}
      source={{ uri }}
      contentFit={contentFit}
      cachePolicy="memory-disk"
      recyclingKey={recyclingKey ?? uri}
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
export function prefetchImages(uris: Array<string | null | undefined>, maxCount = 12): void {
  const valid = Array.from(
    new Set(
      uris.filter((u): u is string => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://'))),
    ),
  )
  if (valid.length === 0) return
  void Image.prefetch(valid.slice(0, maxCount), 'memory-disk').catch(() => {})
}
