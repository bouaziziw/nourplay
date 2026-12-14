import type { NextFunction, Request, Response } from 'express'
import { inspectParentToken, shouldRenewParentToken, signParentToken } from '../parent-token'

/**
 * Sliding renewal of the parent token on EVERY request that carries a still-valid one, not only on the routes
 * guarded by ParentModeGuard. Otherwise a parent who browses unguarded pages (Accueil, Playlists…) for a while
 * sees the 15 min token expire silently, and the first guarded page (a child profile) re-locks parent mode and
 * asks to unlock again. An expired token is never renewed, so an idle parent still gets re-locked.
 */
export function parentTokenRenewalMiddleware(secret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = req.headers['x-parent-token']
    if (secret && typeof raw === 'string' && raw) {
      const info = inspectParentToken(raw, secret)
      if (info && shouldRenewParentToken(info.exp)) {
        res.setHeader('X-Parent-Token', signParentToken(info.sub, secret))
      }
    }
    next()
  }
}
