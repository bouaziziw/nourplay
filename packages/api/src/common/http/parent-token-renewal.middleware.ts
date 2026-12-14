import type { NextFunction, Request, Response } from 'express'
import { hasParentActivity, inspectParentToken, PARENT_ACTIVITY_HEADER, renewParentToken } from '../parent-token'

/**
 * Sliding renewal of the parent token on requests that carry a still-valid one AND are flagged as a deliberate
 * user interaction (`X-Parent-Activity: 1`), not only on the routes guarded by ParentModeGuard. Otherwise a parent
 * who browses unguarded pages (Accueil, Playlists…) sees the 15 min token expire silently, and the first guarded
 * page re-locks parent mode. Background polling (notifications…) never carries the flag, so an unattended
 * dashboard re-locks after 15 min; an expired token is never renewed, and the unlock has an absolute cap.
 */
export function parentTokenRenewalMiddleware(secret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = req.headers['x-parent-token']
    if (secret && typeof raw === 'string' && raw) {
      const info = inspectParentToken(raw, secret)
      const renewed = info ? renewParentToken(info, secret, hasParentActivity(req.headers[PARENT_ACTIVITY_HEADER])) : null
      if (renewed) res.setHeader('X-Parent-Token', renewed)
    }
    next()
  }
}
