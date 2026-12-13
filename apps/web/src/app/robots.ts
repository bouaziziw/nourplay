import type { MetadataRoute } from 'next'

const SITE = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '')

// Les espaces connectés (parent, enfant, TV, partage) ne doivent pas être indexés.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: ['/', '/legal/'], disallow: ['/dashboard/', '/child/', '/tv/', '/shared/', '/auth/'] }],
    sitemap: `${SITE}/sitemap.xml`,
  }
}
