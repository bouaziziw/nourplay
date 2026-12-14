import { JwtService } from '@nestjs/jwt'

/** Durée de vie du déverrouillage « mode parent » (secondes). */
export const PARENT_TOKEN_TTL_SEC = 15 * 60

const jwt = new JwtService({})

/** Clé dérivée : un jeton parent n'est jamais accepté comme jeton d'accès, et inversement. */
const parentKey = (accessSecret: string) => `${accessSecret}::parent-mode`

export function signParentToken(userId: string, accessSecret: string, ttlSec = PARENT_TOKEN_TTL_SEC): string {
  return jwt.sign({ sub: userId, typ: 'parent' }, { secret: parentKey(accessSecret), expiresIn: ttlSec })
}

/** Renvoie l'id utilisateur et l'expiration (s epoch) si le jeton est valide, sinon null. */
export function inspectParentToken(token: string, accessSecret: string): { sub: string; exp: number } | null {
  try {
    const payload = jwt.verify<{ sub?: string; typ?: string; exp?: number }>(token, { secret: parentKey(accessSecret) })
    return payload.typ === 'parent' && payload.sub && payload.exp ? { sub: payload.sub, exp: payload.exp } : null
  } catch {
    return null
  }
}

/** Renvoie l'id utilisateur si le jeton est valide, sinon null. */
export function verifyParentToken(token: string, accessSecret: string): string | null {
  return inspectParentToken(token, accessSecret)?.sub ?? null
}

/**
 * Renouvellement glissant : tant que le parent est actif, un jeton dont il reste moins de la moitié
 * de la durée est remplacé (même durée de vie). Un parent inactif 15 min reste reverrouillé.
 */
export function shouldRenewParentToken(exp: number, nowSec = Math.floor(Date.now() / 1000)): boolean {
  return exp - nowSec < PARENT_TOKEN_TTL_SEC / 2
}
