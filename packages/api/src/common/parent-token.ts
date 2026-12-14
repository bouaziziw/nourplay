import { JwtService } from '@nestjs/jwt'

/** Durée de vie du déverrouillage « mode parent » (secondes). */
export const PARENT_TOKEN_TTL_SEC = 15 * 60

/** Durée maximale absolue d'un déverrouillage, même sous activité continue : ensuite il faut ressaisir le secret. */
export const PARENT_UNLOCK_MAX_SEC = 2 * 60 * 60

/** En-tête envoyé par le client UNIQUEMENT pour une requête issue d'une interaction récente de l'utilisateur. */
export const PARENT_ACTIVITY_HEADER = 'x-parent-activity'

const jwt = new JwtService({})

/** Clé dérivée : un jeton parent n'est jamais accepté comme jeton d'accès, et inversement. */
const parentKey = (accessSecret: string) => `${accessSecret}::parent-mode`

/** `unlockedAt` (s epoch) = moment du déverrouillage initial, conservé à chaque renouvellement pour plafonner la durée totale. */
export function signParentToken(
  userId: string,
  accessSecret: string,
  ttlSec = PARENT_TOKEN_TTL_SEC,
  unlockedAt = Math.floor(Date.now() / 1000),
): string {
  return jwt.sign({ sub: userId, typ: 'parent', ult: unlockedAt }, { secret: parentKey(accessSecret), expiresIn: ttlSec })
}

/** Renvoie l'id utilisateur et l'expiration (s epoch) si le jeton est valide, sinon null. */
export function inspectParentToken(
  token: string,
  accessSecret: string,
): { sub: string; exp: number; ult: number } | null {
  try {
    const payload = jwt.verify<{ sub?: string; typ?: string; exp?: number; ult?: number }>(token, {
      secret: parentKey(accessSecret),
    })
    if (payload.typ !== 'parent' || !payload.sub || !payload.exp) return null
    // Jetons émis avant l'ajout de `ult` : on le déduit de l'expiration.
    return { sub: payload.sub, exp: payload.exp, ult: payload.ult ?? payload.exp - PARENT_TOKEN_TTL_SEC }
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

/**
 * Renouvelle le jeton uniquement si (1) la requête provient d'une interaction récente de l'utilisateur
 * (`activity`), jamais d'un polling en arrière-plan, (2) il reste moins de la moitié de sa durée et
 * (3) le déverrouillage n'a pas dépassé sa durée maximale absolue. Renvoie le nouveau jeton, sinon null.
 */
export function renewParentToken(
  info: { sub: string; exp: number; ult: number },
  accessSecret: string,
  activity: boolean,
  nowSec = Math.floor(Date.now() / 1000),
): string | null {
  if (!activity || !shouldRenewParentToken(info.exp, nowSec)) return null
  const remainingMax = info.ult + PARENT_UNLOCK_MAX_SEC - nowSec
  if (remainingMax <= 0) return null
  return signParentToken(info.sub, accessSecret, Math.min(PARENT_TOKEN_TTL_SEC, remainingMax), info.ult)
}

export const hasParentActivity = (value: string | string[] | undefined): boolean => value === '1'
