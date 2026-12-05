export function getConfiguredCorsOrigins(rawCorsOrigins = process.env.CORS_ORIGINS ?? 'http://localhost:3000'): string[] {
  return rawCorsOrigins
    .split(',')
    .map(origin => origin.trim().replace(/\/$/, ''))
    .filter(Boolean)
}

export function isAllowedCorsOrigin(origin: string | undefined, configuredOrigins = getConfiguredCorsOrigins()): boolean {
  if (!origin) return true
  const cleanOrigin = origin.replace(/\/$/, '')

  if (configuredOrigins.includes(cleanOrigin)) return true

  if (/^https?:\/\/localhost(:\d+)?$/.test(cleanOrigin)) return true

  if (
    cleanOrigin === 'https://nour-play.app' ||
    cleanOrigin === 'https://www.nour-play.app' ||
    cleanOrigin === 'https://nourplay.vercel.app'
  ) {
    return true
  }

  if (
    /^https:\/\/nourplay(-[a-zA-Z0-9_-]+)?\.vercel\.app$/.test(cleanOrigin) ||
    /^https:\/\/nourplay-admin(-[a-zA-Z0-9_-]+)?\.vercel\.app$/.test(cleanOrigin) ||
    /^https:\/\/[a-zA-Z0-9_-]+-bouaziziws-projects\.vercel\.app$/.test(cleanOrigin)
  ) {
    return true
  }

  return false
}
