import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { hasParentActivity, inspectParentToken, PARENT_ACTIVITY_HEADER, renewParentToken } from '../parent-token'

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
    // Sliding renewal, only on a deliberate action of the parent (never background polling), capped overall.
    const renewed = renewParentToken(info, secret, hasParentActivity(req.headers[PARENT_ACTIVITY_HEADER]))
    if (renewed) {
      const res = context.switchToHttp().getResponse?.() as { setHeader?: (k: string, v: string) => void } | undefined
      res?.setHeader?.('X-Parent-Token', renewed)
    }
    return true
  }
}
