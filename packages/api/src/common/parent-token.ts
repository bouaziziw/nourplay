import { JwtService } from '@nestjs/jwt'

/** Durée de vie du déverrouillage « mode parent » (secondes). */
export const PARENT_TOKEN_TTL_SEC = 15 * 60

const jwt = new JwtService({})

/** Clé dérivée : un jeton parent n'est jamais accepté comme jeton d'accès, et inversement. */
const parentKey = (accessSecret: string) => `${accessSecret}::parent-mode`

export function signParentToken(userId: string, accessSecret: string, ttlSec = PARENT_TOKEN_TTL_SEC): string {
  return jwt.sign({ sub: userId, typ: 'parent' }, { secret: parentKey(accessSecret), expiresIn: ttlSec })
}

/** Renvoie l'id utilisateur si le jeton est valide, sinon null. */
export function verifyParentToken(token: string, accessSecret: string): string | null {
  try {
    const payload = jwt.verify<{ sub?: string; typ?: string }>(token, { secret: parentKey(accessSecret) })
    return payload.typ === 'parent' && payload.sub ? payload.sub : null
  } catch {
    return null
  }
}
