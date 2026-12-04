export function getAuthErrorMessage(error: unknown, fallback = 'Une erreur est survenue. Veuillez réessayer.'): string {
  if (
    error instanceof Error
    && (error.name === 'ApiError' || typeof (error as { status?: unknown }).status === 'number')
  ) {
    return error.message
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return 'Le serveur met trop de temps à répondre. Veuillez réessayer.'
  }
  if (error instanceof TypeError) {
    return 'Impossible de contacter le serveur. Vérifiez votre connexion internet.'
  }
  return fallback
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

export function getPasswordStrength(password: string): number {
  if (password.length < 8) return 0
  let score = 0
  if (password.length >= 12) score++
  if (/[A-Z]/.test(password)) score++
  if (/\d/.test(password)) score++
  if (/[@$!%*?&]/.test(password)) score++
  return score
}

export function isStrongPassword(password: string): boolean {
  return password.length >= 12 && /^(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])/.test(password)
}

export function extractTokenFromInput(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    const token = url.searchParams.get('token')
    if (token) return token.trim()
  } catch {
    // Not a full URL; check for query-like substring or return raw token
    const match = trimmed.match(/[?&]token=([^&\s]+)/)
    if (match?.[1]) return decodeURIComponent(match[1]).trim()
  }
  return trimmed
}
