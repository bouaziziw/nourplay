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
 * Glide-backed (Android) image component with memory+disk caching, dark skeleton placeholder,
 * and automatic downsampling to keep memory low and scrolling smooth on Google TV devices.
 */
export const OptimizedImage = memo(function OptimizedImage({
  uri,
  contentFit = 'cover',
  recyclingKey,
  transition = 140,
  priority = 'normal',
  placeholder,
  style,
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
      placeholder={placeholder ?? { blurhash: DEFAULT_BLURHASH }}
      placeholderContentFit="cover"
      style={[{ backgroundColor: '#111827' }, style]}
    />
  )
})

/**
 * Preloads remote thumbnails into expo-image memory/disk cache for instant TV row scrolling.
 */
export function prefetchImages(uris: Array<string | null | undefined>): void {
  const valid = Array.from(
    new Set(
      uris.filter((u): u is string => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://'))),
    ),
  )
  if (valid.length === 0) return
  void Image.prefetch(valid.slice(0, 24), 'memory-disk').catch(() => {})
}
