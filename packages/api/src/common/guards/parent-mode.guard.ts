import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { inspectParentToken, shouldRenewParentToken, signParentToken } from '../parent-token'

/**
 * Protège le mode parent côté serveur : en plus du jeton d'accès, la requête doit porter
 * `x-parent-token`, obtenu en ressaisissant le mot de passe ou le PIN parent.
 * Une session enfant (qui n'a que le jeton d'accès) ne peut donc pas lire ces routes.
 */
@Injectable()
export class ParentModeGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ user?: { sub: string }; headers: Record<string, string | undefined> }>()
    const raw = req.headers['x-parent-token']
    const secret = this.config.get<string>('jwt.accessSecret') ?? ''
    const info = raw && secret ? inspectParentToken(raw, secret) : null
    const owner = info?.sub ?? null
    if (!info || !req.user || owner !== req.user.sub) {
      throw new ForbiddenException({
        message: 'Mode parent verrouillé : saisissez votre mot de passe ou votre code PIN.',
        code: 'PARENT_UNLOCK_REQUIRED',
      })
    }
    // Sliding renewal: an active parent is never kicked out mid-session by the fixed 15 min lifetime.
    if (shouldRenewParentToken(info.exp)) {
      const res = context.switchToHttp().getResponse?.() as { setHeader?: (k: string, v: string) => void } | undefined
      res?.setHeader?.('X-Parent-Token', signParentToken(info.sub, secret))
    }
    return true
  }
}
