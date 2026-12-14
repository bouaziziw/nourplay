const NON_SESSION_AUTH_PATHS = new Set([
  '/auth/login',
  '/auth/login/2fa',
  '/auth/refresh',
  '/auth/register',
  '/auth/reset-password',
  '/auth/verify-email',
  '/auth/magic-link',
  '/auth/magic-link/verify',
  '/auth/forgot-password',
  '/auth/resend-verification',
])

const CREDENTIAL_CHECK_PATH_PATTERNS = [
  /^\/auth\/verify-parent-password$/,
  /^\/users\/me\/profiles\/[^/]+\/pin\/verify$/,
]

const CREDENTIAL_401_MESSAGES = new Set([
  'Mot de passe ou code PIN incorrect',
  'Code PIN incorrect',
  'PIN incorrect',
  'Code TOTP incorrect',
  'Email ou mot de passe incorrect',
])

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function decodeBase64Url(input: string): string {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE64_ALPHABET.indexOf(clean[i]!)
    if (idx === -1) continue
    value = (value << 6) | idx
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((value >> bits) & 0xff)
    }
  }
  let result = ''
  for (let i = 0; i < bytes.length; i++) {
    result += String.fromCharCode(bytes[i]!)
  }
  return result
}

/**
 * Checks whether a JWT access token is expired or will expire within `bufferSec`.
 * Returns `false` if the token is malformed (server validation remains authoritative).
 */
export function isJwtExpiringSoon(token: string, bufferSec = 120, nowMs = Date.now()): boolean {
  if (!token) return true
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return false
  try {
    const decoded = JSON.parse(decodeBase64Url(parts[1])) as { exp?: unknown }
    if (typeof decoded.exp !== 'number') return false
    return decoded.exp * 1000 <= nowMs + bufferSec * 1000
  } catch {
    return false
  }
}

/**
 * Determines whether a 401 response should trigger a silent refresh-token rotation
 * rather than surfacing an error directly to the user.
 */
export function shouldAttemptTokenRefresh(
  status: number,
  path: string,
  hasAuthHeader: boolean,
  errorMessage?: string,
): boolean {
  if (status !== 401 || !hasAuthHeader) return false
  const cleanPath = path.split('?')[0] ?? path
  if (NON_SESSION_AUTH_PATHS.has(cleanPath)) return false
  // A wrong child PIN / parent secret answers 401 too: that is a typo, not an expired session.
  if (CREDENTIAL_CHECK_PATH_PATTERNS.some(re => re.test(cleanPath))) return false
  if (errorMessage && CREDENTIAL_401_MESSAGES.has(errorMessage)) return false
  return true
}

/**
 * Normalizes HTTP error messages from the API (including raw 429 rate-limit responses).
 */
export function normalizeApiErrorMessage(status: number, rawMessage?: string | string[], fallback = ''): string {
  const joined = Array.isArray(rawMessage) ? rawMessage.join('\n') : (rawMessage ?? '')
  if (status === 429 && (!joined || /throttler|too many requests/i.test(joined))) {
    return 'Trop de tentatives. Veuillez patienter une minute avant de réessayer.'
  }
  return joined || fallback
}

/**
 * Maps a refresh-endpoint HTTP status to a session outcome.
 * Only a definitive rejection may clear stored credentials; 5xx/429/network must never log out.
 */
export function classifyRefreshStatus(status: number): 'ok' | 'invalid' | 'transient' {
  if (status === 200 || status === 201) return 'ok'
  if (status === 204 || status === 400 || status === 401 || status === 403) return 'invalid'
  return 'transient'
}
