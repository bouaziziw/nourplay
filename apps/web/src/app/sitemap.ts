import type { MetadataRoute } from 'next'

const SITE = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '')

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date()
  return ['/', '/legal/cgu', '/legal/privacy'].map((path) => ({
    url: `${SITE}${path}`,
    lastModified: now,
  }))
}
