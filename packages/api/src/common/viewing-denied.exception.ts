import { ForbiddenException } from '@nestjs/common'
import { VIEWING_DENIAL_MESSAGES, type ViewingDenialReason } from './viewing-policy'

/** Stable machine-readable code carried in the 403 body so clients do not parse the French message. */
export const VIEWING_DENIED_CODE = 'VIEWING_DENIED'

export function viewingDenied(reason: ViewingDenialReason): ForbiddenException {
  return new ForbiddenException({ message: VIEWING_DENIAL_MESSAGES[reason], code: VIEWING_DENIED_CODE, reason })
}
