import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { UserController } from './user.controller'
import { ParentModeGuard } from '../../common/guards/parent-mode.guard'

/**
 * Une session enfant détient le jeton d'accès du compte : les routes qui modifient les contrôles
 * parentaux doivent exiger en plus le jeton « mode parent » émis après saisie du mot de passe/PIN.
 */
const PARENT_ONLY = [
  'updateProfile',
  'deleteProfile',
  'setViewingBlocked',
  'reactivateProfile',
  'addWatchTime',
  'disableTimer',
  'getParentHistory',
] as const

describe('UserController : routes réservées au mode parent', () => {
  for (const method of PARENT_ONLY) {
    it(`${method} est protégée par ParentModeGuard`, () => {
      const handler = (UserController.prototype as unknown as Record<string, unknown>)[method]
      expect(handler, `${method} introuvable`).toBeTypeOf('function')
      const guards = (Reflect.getMetadata('__guards__', handler as object) ?? []) as unknown[]
      expect(guards).toContain(ParentModeGuard)
    })
  }
})
